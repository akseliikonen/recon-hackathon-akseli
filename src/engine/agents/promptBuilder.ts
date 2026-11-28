// Prompt assembly (PROMPT §6 "Agent prompts"; U1 strategic question; U3 visibility).
//
// Every prompt = { role card, scope, compressed visible world, memory summary + last 2 rounds,
// the move being tested, retriever slices, action menu, output schema }.
// External actors only ever see `visibleStateFor` output: this module never serialises the
// raw WorldState for a non-internal, non-white viewer.
import { z, type ZodType } from "zod";
import { createRetriever } from "../data/retriever";
import { hasOwnKey } from "../world/paths";
import { visibleStateFor, visibilityClassFor, isPathVisible, type VisibleState } from "../world/visibility";
import type {
  ActionDef,
  ActorDef,
  DataSnippet,
  GameContext,
  Move,
  ReactionOption,
  ReactionTreeEntry,
  VisibilityClass,
  WorldState,
} from "../types";
import { ACTOR_RULES, COMMON_RULES, type RoleCard } from "./roles";
import type { AgentContext, AgentPrompt, Viewer } from "./types";

/** Levers whose actions are observable from outside once executed (store openings, prices, ...). */
export const PUBLIC_MOVE_LEVERS: ReadonlySet<string> = new Set(["capacity", "location", "channel", "price", "marketing", "assortment", "exit"]);

const CLASS_RANK: Record<VisibilityClass, number> = { public: 0, counterparty: 1, regulator: 1, internal: 2, full: 3 };

export function isInternalViewer(cls: VisibilityClass): boolean {
  return cls === "internal" || cls === "full";
}

/** Rounds numbers for prompts: integers for large values, 3 decimals otherwise. */
export function roundForPrompt(v: number): number {
  if (!Number.isFinite(v)) return v;
  if (Math.abs(v) >= 1000) return Math.round(v);
  return Math.round(v * 1000) / 1000;
}

function roundDeep<T>(v: T): T {
  if (typeof v === "number") return roundForPrompt(v) as T;
  if (Array.isArray(v)) return v.map(roundDeep) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = roundDeep(x);
    return out as T;
  }
  return v;
}

/** Compact, prompt-sized view of a VisibleState (already filtered for the viewer). */
export function compressVisibleState(vs: VisibleState, opts: { events?: number } = {}): Record<string, unknown> {
  const c = vs.company;
  const company: Record<string, unknown> = {
    id: c.id,
    kpis: c.kpis,
    footprint: c.footprint.map((f) => ({ city: f.city, stores: f.stores })),
    strategy: {
      entryMode: c.strategy.entryMode,
      positioning: c.strategy.positioning,
      channels: c.strategy.channels,
      ...(c.strategy.activeMoves ? { activeMoves: c.strategy.activeMoves.map((m) => m.title) } : {}),
    },
  };
  if (c.commitments.length) company.commitments = c.commitments.map((x) => ({ id: x.id, kind: x.kind, description: x.description, status: x.status, ...(x.amount !== undefined ? { amount: x.amount } : {}), ...(x.amountPerQ !== undefined ? { amountPerQ: x.amountPerQ } : {}) }));
  if (c.pipeline) company.pipeline = c.pipeline.map((p) => ({ city: p.city, stores: p.stores, opensRound: p.opensRound }));
  if (c.operating) company.operating = c.operating;
  if (c.homeKpis) company.homeKpis = c.homeKpis;
  if (c.flags?.length) company.flags = c.flags;
  if (c.assumptions?.length) company.assumptions = c.assumptions.map((a) => ({ id: a.id, text: a.text, confidence: a.confidence, provenance: a.provenance }));

  const out: Record<string, unknown> = {
    round: vs.meta.round,
    quarter: vs.meta.quarterLabel,
    company,
    market: vs.market,
    environment: vs.environment,
    otherActors: Object.values(vs.actors).map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      posture: a.posture,
      kpis: a.kpis,
      lastActions: a.lastActions.slice(-2).map((x) => ({ id: x.id, round: x.round, action: x.action, title: x.title })),
      ...(a.relationship !== undefined ? { relationship: a.relationship } : {}),
    })),
    recentEvents: vs.events.slice(-(opts.events ?? 8)).map((e) => ({ id: e.id, round: e.round, source: e.source, type: e.type, title: e.title, description: e.description })),
  };
  if (vs.opportunities?.length) out.opportunities = vs.opportunities.map((o) => ({ id: o.id, kind: o.kind, title: o.title, urgency: o.urgency }));
  if (vs.tripwires?.length) out.tripwires = vs.tripwires.map((t) => ({ id: t.id, signal: t.signal, threshold: t.threshold, status: t.status }));
  return roundDeep(out);
}

/** The move as a viewer may know it. External actors see only publicly observable lever actions. */
export function moveForViewer(move: Move | undefined, cls: VisibilityClass): Record<string, unknown> | undefined {
  if (!move) return undefined;
  if (isInternalViewer(cls)) {
    return { id: move.id, title: move.title, posture: move.posture, rationale: move.rationale, actions: move.actions, ...(move.assumptions?.length ? { assumptions: move.assumptions.map((a) => a.text) } : {}) };
  }
  const visible = move.actions.filter((a) => PUBLIC_MOVE_LEVERS.has(a.lever) && a.timing !== "conditional");
  return {
    observedActions: visible.map((a) => ({ lever: a.lever, action: a.action, params: a.params })),
    note: "Only publicly observable actions are listed. The entrant's internal plans, budgets and reasoning are not visible to you.",
  };
}

/** Upstream options a viewer may know about (public ones, its own, and for internals the ones touching the company). */
export function visibleUpstream(entries: readonly ReactionTreeEntry[] | undefined, viewer: Viewer, state: WorldState): ReactionOption[] {
  if (!entries?.length) return [];
  const cls = visibilityClassFor(viewer.type, viewer.actorId, state);
  const out: ReactionOption[] = [];
  for (const e of entries) {
    for (const o of e.options) {
      const own = o.actorId === viewer.actorId;
      const internalSees = isInternalViewer(cls) && (o.effects.some((x) => x.path.startsWith("company.")) || (hasOwnKey(state.actors, o.actorId) && state.actors[o.actorId].type === "internal"));
      if (cls !== "full" && !own && o.visibility !== "public" && !internalSees) continue;
      if (cls === "full" || own) {
        out.push(o);
        continue;
      }
      out.push({ ...o, effects: o.effects.filter((x) => isPathVisible(cls, viewer.actorId, x.path, state)) });
    }
  }
  return out;
}

function upstreamLines(options: readonly ReactionOption[]): string {
  if (!options.length) return "(none)";
  return options
    .map((o) => `- ${o.id} [${o.actorId}] ${o.action}: ${o.title} (likelihood ~${roundForPrompt(o.likelihood)}; ${o.effects.map((e) => `${e.path} ${e.op} ${e.value}`).join(", ") || "no observable effects"})`)
    .join("\n");
}

/** All actor definitions of a game (industry, country and company stakeholders). */
export function allActorDefs(game: GameContext): ActorDef[] {
  return [...game.industry.competitors, ...game.industry.customerSegments, ...game.industry.partnerTypes, ...game.industry.otherActors, ...game.country.stakeholders, ...game.company.stakeholders];
}

export function actorDefOf(game: GameContext, actorId: string): ActorDef | undefined {
  return allActorDefs(game).find((d) => d.id === actorId);
}

/** The action menu entries an actor may use: its own menu ∩ the industry menu for its type. */
export function menuFor(game: GameContext, actorId: string, state?: WorldState): ActionDef[] {
  const def = actorDefOf(game, actorId);
  const type = def?.type ?? (state && hasOwnKey(state.actors, actorId) ? state.actors[actorId].type : undefined);
  if (!type) return [];
  const allowed = def ? new Set(def.actionMenu) : undefined;
  return game.industry.actionMenu.filter((a) => a.actorTypes.includes(type) && (!allowed || allowed.has(a.id)));
}

function menuLines(menu: readonly ActionDef[]): string {
  return menu
    .map((a) => {
      const fx = a.effects.map((e) => `${e.path} ${e.op} ${e.value}${e.range ? ` (typical ${e.range[0]}..${e.range[1]})` : ""}${e.durationRounds ? ` for ${e.durationRounds} round(s)` : ""}`).join("; ");
      return `- ${a.id} (${a.reactionType}, ${a.visibility}): ${a.label}. ${a.description}${fx ? ` Effects: ${fx}` : ""}`;
    })
    .join("\n");
}

const schemaCache = new WeakMap<object, string>();

/** JSON Schema of an output schema, as compact text (cached). */
export function schemaText(schema: ZodType): string {
  const hit = schemaCache.get(schema);
  if (hit) return hit;
  let text: string;
  try {
    text = JSON.stringify(z.toJSONSchema(schema, { unrepresentable: "any" }));
  } catch {
    text = "(schema unavailable; follow the field list in the task)";
  }
  schemaCache.set(schema, text);
  return text;
}

function snippetLines(snippets: readonly DataSnippet[], maxChars = 1200): string {
  if (!snippets.length) return "(none)";
  return snippets
    .map((s) => {
      const body = JSON.stringify(roundDeep(s.content));
      const tag = [s.confidence, s.provenance].filter(Boolean).join("/");
      return `[${s.id}] ${s.title}${tag ? ` (${tag})` : ""}: ${body.length > maxChars ? `${body.slice(0, maxChars)}…` : body}`;
    })
    .join("\n");
}

function actorBlock(vs: VisibleState, def: ActorDef | undefined): Record<string, unknown> {
  const self = vs.self;
  const block: Record<string, unknown> = { id: vs.viewer.actorId, visibility: vs.viewer.visibility };
  if (self) {
    Object.assign(block, {
      name: self.name,
      type: self.type,
      kind: self.kind,
      posture: self.posture,
      kpis: self.kpis,
      resources: self.resources,
      ...(self.relationship !== undefined ? { relationshipWithCompany: self.relationship } : {}),
      incentives: self.incentives ?? def?.incentives.value,
      privateMemo: self.memo || "(empty)",
      lastActions: self.lastActions.slice(-3).map((a) => ({ id: a.id, round: a.round, action: a.action, title: a.title })),
    });
  }
  if (def) {
    block.description = def.description;
    block.reactionStyle = def.reactionStyle.value;
    block.triggers = def.triggers.map((t) => ({ id: t.id, reason: t.reason, priority: t.priority }));
  }
  // What this actor sees beyond the shared world view (counterparty terms, filings).
  if (vs.company.commitments.length && !isInternalViewer(vs.viewer.visibility)) {
    block.yourTermsWithCompany = vs.company.commitments.map((c) => ({ id: c.id, kind: c.kind, description: c.description, ...(c.amountPerQ !== undefined ? { amountPerQ: c.amountPerQ } : {}) }));
  }
  return roundDeep(block);
}

export interface PromptSpec<I> {
  card: RoleCard;
  ctx: AgentContext<I>;
  scope: readonly string[];
  schema: ZodType;
  /** Who the prompt is for. The first viewer's class decides the shared world view. */
  viewers: readonly Viewer[];
  /** The concrete task for this call. */
  task: string;
  /** Agent id used to pick retriever slices (role policy). */
  retrieverId: string;
  /** Include actor blocks + action menus for these actor ids. */
  actorIds?: readonly string[];
  upstream?: readonly ReactionTreeEntry[];
  /** Extra sections (title → body). */
  sections?: { title: string; body: string }[];
}

/**
 * Builds the system + user prompt. For mixed-visibility groups (e.g. regulator + public), the
 * shared world view uses the MOST restrictive class; each actor block adds only what that actor
 * itself may see.
 */
export function buildAgentPrompt<I>(spec: PromptSpec<I>): AgentPrompt {
  const { ctx, card } = spec;
  const state = ctx.state;
  const viewers = spec.viewers.length ? spec.viewers : [{ type: "white" as const, actorId: card.role }];
  const views = viewers.map((v) => visibleStateFor(v.type, v.actorId, state));
  const shared = views.reduce((min, v) => (CLASS_RANK[v.viewer.visibility] < CLASS_RANK[min.viewer.visibility] ? v : min), views[0]);
  const cls = shared.viewer.visibility;
  const internal = isInternalViewer(cls);
  const isActorAgent = !!spec.actorIds?.length;

  const system = [
    `ROLE: ${card.title}`,
    card.mission,
    `Responsibilities:\n${card.responsibilities.map((r) => `- ${r}`).join("\n")}`,
    `Rules:\n${[...COMMON_RULES, ...(isActorAgent ? ACTOR_RULES : []), ...card.rules].map((r) => `- ${r}`).join("\n")}`,
    `SCOPE (allowed effect paths; $self = the actor you play): ${spec.scope.length ? spec.scope.join(", ") : "none — you propose no effects"}`,
    `OUTPUT SCHEMA (JSON Schema): ${schemaText(spec.schema)}`,
  ].join("\n\n");

  const sections: { title: string; body: string }[] = [];
  if (internal && shared.meta.strategicQuestion) sections.push({ title: "STRATEGIC QUESTION", body: shared.meta.strategicQuestion });
  sections.push({ title: "TASK", body: spec.task });
  const season = state.environment.season;
  sections.push({ title: "TIME", body: `Round ${shared.meta.round}, ${shared.meta.quarterLabel}, season: ${season}. Wave ${ctx.wave ?? 0}.` });
  sections.push({ title: `WORLD (as observable with "${cls}" visibility)`, body: JSON.stringify(compressVisibleState(shared)) });
  if (shared.hidden.length) sections.push({ title: "HIDDEN FROM YOU", body: shared.hidden.map((h) => `- ${h}`).join("\n") });

  if (internal) {
    const digests = state.memory.lastRounds.slice(-2).map((d) => ({ round: d.round, quarter: d.quarterLabel, move: d.moveTitle, world: d.worldTitle, summary: d.summary }));
    sections.push({ title: "MEMORY", body: JSON.stringify({ summary: state.memory.summary || "(none yet)", lastRounds: digests }) });
  }

  const move = moveForViewer(ctx.move, cls);
  if (move) sections.push({ title: internal ? "MOVE BEING TESTED" : "WHAT THE ENTRANT DID (observable)", body: JSON.stringify(move) });

  if (isActorAgent) {
    const blocks = spec.actorIds!.map((id) => {
      const vi = views[viewers.findIndex((v) => v.actorId === id)] ?? visibleStateFor(viewers[0].type, id, state);
      return actorBlock(vi, actorDefOf(ctx.game, id));
    });
    sections.push({ title: "ACTORS YOU PLAY (each block is private to that actor)", body: blocks.map((b) => JSON.stringify(b)).join("\n") });
    const menuSeen = new Set<string>();
    const menus: string[] = [];
    for (const id of spec.actorIds!) {
      const m = menuFor(ctx.game, id, state);
      menus.push(`${id}: ${m.map((a) => a.id).join(", ") || "(none)"}`);
      for (const a of m) menuSeen.add(a.id);
    }
    const menuDefs = ctx.game.industry.actionMenu.filter((a) => menuSeen.has(a.id));
    sections.push({ title: "ACTION MENU", body: `${menuLines(menuDefs)}\nAvailable per actor:\n${menus.join("\n")}` });
    const ups = viewers.flatMap((v) => visibleUpstream(spec.upstream, v, state));
    const uniq = [...new Map(ups.map((o) => [o.id, o])).values()];
    sections.push({ title: "EARLIER REACTIONS ON THE NOTICE BOARD (alternatives; any of them may have happened)", body: upstreamLines(uniq) });
  }

  const retriever = ctx.retriever ?? createRetriever(ctx.game);
  const snippets = retriever.forAgent(spec.retrieverId, state, ctx.maxSnippets ?? 6);
  sections.push({ title: "DATA SLICES (cite their ids as evidence)", body: snippetLines(snippets) });
  for (const s of spec.sections ?? []) sections.push(s);

  const user = sections.map((s) => `## ${s.title}\n${s.body}`).join("\n\n");
  return { system, user };
}
