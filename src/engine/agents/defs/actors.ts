// Actor agents (PROMPT §6 #4–#10; U3; U4 step 1): competitors (one agent per competitor),
// Customer & Demand, Channel & Partners, Regulator & Public, CFO, Operations, People.
// Each returns, per actor played, 2–3 alternative ReactionOptions with rough likelihoods.
import { ActorAgentOutputSchema } from "../../schemas";
import type { Rng } from "../../rng";
import { conditionPaths, evaluateCondition } from "../../world/conditions";
import { hasOwnKey } from "../../world/paths";
import { seasonFor } from "../../world/calendar";
import { isPathVisible, visibilityClassFor, visibleRefIds, visibleStateFor } from "../../world/visibility";
import type {
  ActionDef,
  ActorAgentOutput,
  ActorDef,
  ActorType,
  AgentGroup,
  BaseRate,
  Confidence,
  Effect,
  EffectTemplate,
  Evidence,
  GameContext,
  ReactionOption,
  ReactionTreeEntry,
  WorldState,
} from "../../types";
import { actorDefOf, buildAgentPrompt, menuFor, moveForViewer, visibleUpstream } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { rejectionWarnings, sanitizeEffects } from "../sanitize";
import { AGENT_SCOPES } from "../scopes";
import { joinList, lowerFirst, overlap, pick, roughLikelihoods, stripDot, tokens } from "../text";
import type { AgentContext, AgentDef, AgentRole, Viewer } from "../types";

export type ActorReactionOut = ActorAgentOutput["reactions"][number];

export interface ActorAgentInput {
  /** Actors to play in this call (subset of the agent's actors; default all). */
  actorIds?: string[];
  /** Earlier waves of this decision (chain reactions, U3). */
  upstream?: ReactionTreeEntry[];
}

export type ActorAgentDef = AgentDef<ActorAgentInput, ActorAgentOutput>;

/** Group agents that play several actors. */
export const GROUP_AGENT_IDS = ["customer_demand", "channel_partners", "regulator_public", "cfo", "operations", "people"] as const;
export type GroupAgentId = (typeof GROUP_AGENT_IDS)[number];

export function competitorAgentId(actorId: string): string {
  return `competitor:${actorId}`;
}

const ROLE_GROUP: Record<AgentRole, AgentGroup> = Object.fromEntries(Object.values(ROLE_CARDS).map((c) => [c.role, c.group])) as Record<AgentRole, AgentGroup>;

function actorType(game: GameContext, state: WorldState, actorId: string): ActorType {
  const def = actorDefOf(game, actorId);
  if (def) return def.type;
  return hasOwnKey(state.actors, actorId) ? state.actors[actorId].type : "public";
}

function actorName(game: GameContext, state: WorldState, actorId: string): string {
  return actorDefOf(game, actorId)?.name ?? (hasOwnKey(state.actors, actorId) ? state.actors[actorId].name : actorId);
}

export function optionId(state: WorldState, wave: number, actorId: string, k: number): string {
  return `opt-r${state.meta.round}-w${wave}-${actorId}-${k + 1}`;
}

/** Base rate of a reaction type for an actor type (pack data). */
export function baseRateFor(game: GameContext, reactionType: string, type: ActorType): BaseRate | undefined {
  return game.industry.baseRates.find((b) => b.reactionType === reactionType && (!b.actorTypes || b.actorTypes.includes(type)));
}

const isPassive = (a: ActionDef) => a.effects.length === 0;

/** Triggers of the actor that fire on what the actor can observe (U3: no reaction to hidden data). */
export function firedTriggers(game: GameContext, state: WorldState, actorId: string): ActorDef["triggers"] {
  const def = actorDefOf(game, actorId);
  if (!def) return [];
  const cls = visibilityClassFor(def.type, actorId, state);
  return def.triggers.filter((t) => {
    const paths = conditionPaths(t.when, { self: actorId, companyId: state.meta.companyId });
    if (!paths.every((p) => isPathVisible(cls, actorId, p, state))) return false;
    try {
      return evaluateCondition(t.when, state, undefined, { self: actorId });
    } catch {
      return false;
    }
  });
}

function sampleValue(t: EffectTemplate, rng: Rng): { value: number | string; strength: number } {
  if (typeof t.value !== "number") return { value: t.value, strength: 0.5 };
  if (!t.range) return { value: t.value, strength: 0.5 };
  const [a, b] = t.range;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let v = lo + (hi - lo) * rng.next();
  const typical = Math.abs(t.value);
  if (typical >= 1000) v = Math.round(v / 1000) * 1000;
  else if (Number.isInteger(t.value) && Number.isInteger(lo) && Number.isInteger(hi) && t.op === "add") v = Math.round(v);
  else v = Math.round(v * 1000) / 1000;
  const neutral = t.op === "mul" ? 1 : 0;
  const span = Math.max(Math.abs(lo - neutral), Math.abs(hi - neutral)) || 1;
  return { value: v, strength: Math.min(1, Math.abs(v - neutral) / span) };
}

function resolveTokens(path: string, self: string, companyId: string): string {
  return path
    .split(".")
    .map((s) => (s === "$self" ? self : s === "$company" ? companyId : s))
    .join(".");
}

function weakConfidence(c: Confidence | undefined): Confidence {
  return c === "verified" || c === "estimate" ? "estimate" : "assumption";
}

interface MockEnv {
  game: GameContext;
  state: WorldState;
  wave: number;
  agentId: string;
  ctx: AgentContext<ActorAgentInput>;
}

/** Seeded, data-driven reaction options for one actor. */
export function mockActorReaction(env: MockEnv, actorId: string, rng: Rng): ActorReactionOut {
  const { game, state, wave, agentId } = env;
  const def = actorDefOf(game, actorId);
  const type = actorType(game, state, actorId);
  const name = actorName(game, state, actorId);
  const company = game.company.identity.name;
  const viewer: Viewer = { type, actorId };
  const cls = visibilityClassFor(type, actorId, state);
  const vs = visibleStateFor(type, actorId, state);
  const menu = menuFor(game, actorId, state);
  const active = menu.filter((a) => !isPassive(a));
  const passive = menu.find(isPassive);
  const fired = firedTriggers(game, state, actorId);
  const topPriority = fired.length ? Math.min(...fired.map((t) => t.priority)) : 4;

  // What the actor can observe: the move's public face, visible events, upstream options.
  const moveView = moveForViewer(env.ctx.move, cls);
  const upstream = visibleUpstream(env.ctx.input.upstream, viewer, state).filter((o) => o.actorId !== actorId && o.effects.length > 0);
  const moveText = env.ctx.move ? JSON.stringify(moveView) : "";
  const context = tokens(`${moveText} ${upstream.map((o) => `${o.action} ${o.reactionType} ${o.title}`).join(" ")} ${vs.events.slice(-4).map((e) => e.title).join(" ")}`);

  const weightOf = (a: ActionDef) => {
    const br = baseRateFor(game, a.reactionType, type);
    const base = br?.rate.value ?? 0.25;
    const affinity = 1 + Math.min(1, 0.35 * overlap(tokens(`${a.id} ${a.reactionType} ${a.label} ${a.description} ${a.effects.map((e) => e.path).join(" ")}`), context));
    const urgency = topPriority === 1 ? 1.4 : topPriority === 2 ? 1.2 : topPriority === 3 ? 1.05 : 0.85;
    return base * affinity * urgency;
  };

  // Pick active actions without replacement, weighted.
  const wantActive = passive ? (active.length >= 2 && rng.chance(0.5) ? 2 : 1) : Math.min(3, Math.max(2, active.length));
  const pool = active.map((a) => ({ a, w: weightOf(a) }));
  const chosen: { a: ActionDef; w: number }[] = [];
  while (chosen.length < wantActive && pool.length) {
    const total = pool.reduce((s, x) => s + x.w, 0);
    let r = rng.next() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].w;
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    chosen.push(pool.splice(idx, 1)[0]);
  }

  const passiveRate = (passive && baseRateFor(game, passive.reactionType, type)?.rate.value) ?? 0.4;
  const passiveWeight = passiveRate * (topPriority === 1 ? 0.45 : topPriority === 2 ? 0.7 : 1) * (wave > 0 ? 1.15 : 1);
  const entries: { a?: ActionDef; w: number }[] = [...chosen];
  if (passive || entries.length < 2) entries.push({ a: passive, w: passiveWeight });
  while (entries.length < 2) entries.push({ a: undefined, w: passiveWeight });
  const likelihoods = roughLikelihoods(entries.map((e) => e.w));

  const season = seasonFor(game.industry, state.meta, state.meta.round);
  const when = `${state.meta.quarterLabel}${season ? `, ${season.label.toLowerCase()}` : ""}`;
  const incentives = (def?.incentives.value ?? []).slice().sort((x, y) => (y.weight ?? 0) - (x.weight ?? 0));
  const style = def ? stripDot(def.reactionStyle.value) : "";
  const moveEvent = [...vs.events].reverse().find((e) => e.type === "move");
  const chainFrom = upstream.length ? pick(rng, upstream.slice(0, 2)) : undefined;
  const reactsTo = chainFrom ? [chainFrom.id] : moveEvent ? [moveEvent.id] : [];

  const options: ReactionOption[] = entries.map((e, k) => {
    const id = optionId(state, wave, actorId, k);
    if (!e.a || isPassive(e.a)) {
      const a = e.a;
      const title = pick(rng, ["holds course", "waits and watches", "makes no visible move"]);
      return {
        id,
        actorId,
        title: `${name} ${title}`,
        description: `${name} sees ${chainFrom ? `${lowerFirst(chainFrom.title)}` : `${company}'s move`} in ${when} but ${pick(rng, ["keeps its current plan", "does not change course yet", "treats it as too small to answer"])}.`,
        action: a?.id ?? "custom",
        reactionType: a?.reactionType ?? "ignore",
        likelihood: likelihoods[k],
        effects: [],
        rationale: `${style ? `${style}. ` : ""}${fired.length ? `Trigger "${fired[0].reason}" fired, but waiting is still an option.` : "No trigger the actor can observe has fired."}`,
        evidence: evidenceFor(game, a?.reactionType ?? "ignore", type, actorId),
        confidence: weakConfidence(baseRateFor(game, a?.reactionType ?? "ignore", type)?.rate.confidence),
        visibility: "public",
        intensity: "low",
        ...(reactsTo.length ? { reactsTo } : {}),
      };
    }
    const a = e.a;
    let strength = 0;
    const effects: Effect[] = a.effects.map((t) => {
      const s = sampleValue(t, rng);
      strength = Math.max(strength, s.strength);
      return {
        path: resolveTokens(t.path, actorId, state.meta.companyId),
        op: t.op,
        value: s.value,
        ...(t.durationRounds ? { durationRounds: t.durationRounds } : {}),
        reason: `${name}: ${a.label}`,
        source: agentId,
      };
    });
    const intensity = strength < 0.4 ? "low" : strength > 0.75 ? "high" : "medium";
    const motive = incentives.length ? pick(rng, incentives.slice(0, 2)).text : style;
    const lead = chainFrom
      ? pick(rng, [`After ${lowerFirst(chainFrom.title)}`, `Reacting to ${lowerFirst(chainFrom.title)}`])
      : pick(rng, [`As ${company} arrives`, `Facing ${company}'s entry`, `With ${company} now in the market`]);
    return {
      id,
      actorId,
      title: `${name}: ${a.label}`,
      description: `${lead} in ${when}, ${name} acts: ${lowerFirst(stripDot(a.description))} (${intensity} intensity).`,
      action: a.id,
      reactionType: a.reactionType,
      likelihood: likelihoods[k],
      effects,
      rationale: `${motive ? `Incentive: ${lowerFirst(stripDot(motive))}. ` : ""}${fired.length ? `Trigger: ${stripDot(fired[0].reason)}. ` : ""}${style ? `Style: ${lowerFirst(style)}.` : ""}`.trim() || a.description,
      evidence: evidenceFor(game, a.reactionType, type, actorId),
      confidence: weakConfidence(baseRateFor(game, a.reactionType, type)?.rate.confidence),
      visibility: a.visibility,
      intensity,
      ...(reactsTo.length ? { reactsTo } : {}),
      ...(chainFrom && k === 0 ? { requires: [chainFrom.id] } : {}),
    };
  });

  const observed = [
    ...(env.ctx.move && moveView && "observedActions" in moveView ? (moveView.observedActions as { lever: string; action: string }[]).map((x) => `entrant ${x.lever}: ${x.action}`) : env.ctx.move ? [`move: ${env.ctx.move.title}`] : []),
    ...vs.events.slice(-3).map((e) => `event ${e.id}: ${e.title}`),
    ...upstream.slice(0, 3).map((o) => `option ${o.id}: ${o.title}`),
  ];
  return {
    actorId,
    observed,
    options,
    memoUpdate: `${state.meta.quarterLabel}: weighed ${joinList(options.map((o) => o.action))}${fired.length ? ` (${stripDot(fired[0].reason)})` : ""}.`,
  };
}

function evidenceFor(game: GameContext, reactionType: string, type: ActorType, actorId: string): Evidence[] {
  const ev: Evidence[] = [];
  const br = baseRateFor(game, reactionType, type);
  if (br) ev.push({ kind: "data", ref: `baserate.${br.id}`, confidence: br.rate.confidence, note: `${br.description}: ~${br.rate.value}` });
  const def = actorDefOf(game, actorId);
  if (def) ev.push({ kind: "data", ref: `actor.${actorId}`, confidence: def.reactionStyle.confidence });
  if (br) {
    const an = game.country.analogies.find((a) => a.baseRateIds?.includes(br.id));
    if (an) ev.push({ kind: "analogy", ref: `analogy.${an.id}`, confidence: an.outcome.confidence });
  }
  if (!ev.length) ev.push({ kind: "assumption", ref: "assumption", confidence: "assumption", note: "No base rate in the pack; rough default." });
  return ev;
}

export interface ActorAgentSpec {
  id: string;
  role: AgentRole;
  title: string;
  actorIds: string[];
}

/** Creates an actor agent (any role from #4–#10) over a set of pack actors. */
export function createActorAgent(spec: ActorAgentSpec): ActorAgentDef {
  const card = ROLE_CARDS[spec.role];
  const scope = AGENT_SCOPES[spec.role];
  const group = ROLE_GROUP[spec.role];
  const playing = (ctx: AgentContext<ActorAgentInput>) => {
    const req = ctx.input?.actorIds?.length ? ctx.input.actorIds : spec.actorIds;
    return req.filter((id) => spec.actorIds.includes(id));
  };

  return {
    id: spec.id,
    role: spec.role,
    title: spec.title,
    group,
    tier: card.tier,
    scope,
    phase: group === "blue_internal" ? "COMPANY_RESPONDS" : "ACTORS_REACT",
    outputSchema: ActorAgentOutputSchema,
    actorIds: spec.actorIds,

    buildPrompt(ctx) {
      const ids = playing(ctx);
      const viewers = ids.map((id) => ({ type: actorType(ctx.game, ctx.state, id), actorId: id }));
      return buildAgentPrompt({
        card,
        ctx,
        scope,
        schema: ActorAgentOutputSchema,
        viewers,
        actorIds: ids,
        upstream: ctx.input?.upstream,
        retrieverId: spec.id,
        task:
          `Play these actors: ${ids.join(", ")}. For EACH actor return one entry in "reactions" with 2–3 alternative options ` +
          `(ids may be anything; they are renumbered), rough likelihoods per actor, effects within scope, rationale, evidence and confidence. ` +
          `Use actorId exactly as given.`,
      });
    },

    mock(ctx, rng) {
      const ids = playing(ctx);
      const env: MockEnv = { game: ctx.game, state: ctx.state, wave: ctx.wave ?? 0, agentId: spec.id, ctx };
      // One stream per actor: the output for an actor does not depend on who else is played.
      return { reactions: ids.map((id) => mockActorReaction(env, id, rng.fork(id))) };
    },

    finalize(output, ctx, info) {
      const warnings: string[] = [];
      const ids = playing(ctx);
      const wave = ctx.wave ?? 0;
      const state = ctx.state;
      const byActor = new Map<string, ActorReactionOut>();
      for (const r of output.reactions) {
        if (!ids.includes(r.actorId)) {
          warnings.push(`${spec.id}: dropped reaction for actor "${r.actorId}" (not played in this call)`);
          continue;
        }
        if (byActor.has(r.actorId)) {
          warnings.push(`${spec.id}: duplicate reaction for ${r.actorId} ignored`);
          continue;
        }
        byActor.set(r.actorId, r);
      }
      let fb: ActorAgentOutput | undefined;
      const reactions: ActorReactionOut[] = [];
      for (const id of ids) {
        let r = byActor.get(id);
        if (!r) {
          fb ??= info.fallback();
          r = fb.reactions.find((x) => x.actorId === id);
          if (!r) continue;
          if (info.source === "live") warnings.push(`${spec.id}: no reaction for ${id} in the LLM output; used the seeded mock`);
        }
        reactions.push(normaliseReaction(r, ctx, spec.id, scope, group, wave, state, warnings));
      }
      return { output: { reactions }, warnings };
    },

    describe(output) {
      const effectsCount = output.reactions.reduce((s, r) => s + r.options.reduce((t, o) => t + o.effects.length, 0), 0);
      const parts = output.reactions.map((r) => `${r.actorId}: ${r.options.map((o) => `${o.action} ~${Math.round(o.likelihood * 100)}%`).join(" / ")}`);
      const reactsTo = [...new Set(output.reactions.flatMap((r) => r.options.flatMap((o) => o.reactsTo ?? [])))];
      return { summary: `${spec.title}: ${parts.join("; ")}`, effectsCount, actorIds: output.reactions.map((r) => r.actorId), reactsTo };
    },
  };
}

function normaliseReaction(
  r: ActorReactionOut,
  ctx: AgentContext<ActorAgentInput>,
  agentId: string,
  scope: readonly string[],
  group: AgentGroup,
  wave: number,
  state: WorldState,
  warnings: string[],
): ActorReactionOut {
  const actorId = r.actorId;
  const type = actorType(ctx.game, state, actorId);
  const menu = menuFor(ctx.game, actorId, state);
  const viewer: Viewer = { type, actorId };
  const upstreamIds = new Set(visibleUpstream(ctx.input?.upstream, viewer, state).map((o) => o.id));
  const refIds = visibleRefIds(type, actorId, state);
  const companySide = group === "blue_internal";

  const options = r.options.map((o, k) => {
    const menuDef = menu.find((a) => a.id === o.action);
    let action = o.action;
    if (!menuDef && action !== "custom") {
      warnings.push(`${agentId}/${actorId}: action "${action}" is not on the menu; recorded as custom`);
      action = "custom";
    }
    const { kept, rejected } = sanitizeEffects(o.effects, { scope, self: actorId, companyId: state.meta.companyId, companySide, agentId });
    warnings.push(...rejectionWarnings(agentId, rejected, actorId));
    const requires = (o.requires ?? []).filter((id) => upstreamIds.has(id));
    const reactsTo = (o.reactsTo ?? []).filter((id) => upstreamIds.has(id) || refIds.has(id));
    if ((o.reactsTo ?? []).length !== reactsTo.length || (o.requires ?? []).length !== requires.length) {
      warnings.push(`${agentId}/${actorId}: removed references to events/options the actor cannot observe`);
    }
    const lk = Number.isFinite(o.likelihood) ? Math.min(1, Math.max(0, o.likelihood)) : 0;
    const out: ReactionOption = {
      ...o,
      id: optionId(state, wave, actorId, k),
      actorId,
      action,
      reactionType: menuDef?.reactionType ?? o.reactionType,
      visibility: menuDef?.visibility ?? o.visibility,
      likelihood: lk,
      effects: kept,
    };
    if (requires.length) out.requires = requires;
    else delete out.requires;
    if (reactsTo.length) out.reactsTo = reactsTo;
    else delete out.reactsTo;
    return out;
  });
  if (options.every((o) => o.likelihood === 0)) options.forEach((o) => (o.likelihood = Math.round((1 / options.length) * 100) / 100));
  return { ...r, options };
}

/** Turns an actor agent output into reaction-tree entries (one per actor). */
export function toReactionTreeEntries(def: Pick<AgentDef, "id" | "group">, output: ActorAgentOutput, wave: number, source: "llm" | "mock" | "fallback"): ReactionTreeEntry[] {
  return output.reactions.map((r) => ({
    actorId: r.actorId,
    agentId: def.id,
    group: def.group,
    wave,
    options: r.options,
    ...(r.observed.length ? { observed: r.observed } : {}),
    source,
  }));
}
