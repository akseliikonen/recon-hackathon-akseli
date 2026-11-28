// Scribe (PROMPT §6 #13): memory compression, actor memos (only what each actor could
// observe), tripwire maintenance. KPI figures and tripwire status checks come from code.
import { ScribeSchema } from "../../schemas";
import { evaluateCondition } from "../../world/conditions";
import { hasOwnKey } from "../../world/paths";
import type { ActorReaction, Kpis, Move, Scribe, Tripwire, WorldState } from "../../types";
import { buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { joinList, stripDot } from "../text";
import type { AgentContext, AgentDef } from "../types";

const card = ROLE_CARDS.scribe;

export interface ScribeInput {
  /** State before the round (for deltas); `ctx.state` is the state after the chosen world. */
  prevState?: WorldState;
  move?: Move;
  world?: { id: string; title: string; reactions: ActorReaction[] };
}

const DIGEST_KPIS: (keyof Kpis)[] = ["storesOpen", "revenueQ", "ebitQ", "cash", "marketSharePct", "awareness", "nps", "homeMarketStrain"];

export function digestKpis(state: WorldState): Partial<Kpis> {
  const out: Partial<Kpis> = {};
  for (const k of DIGEST_KPIS) out[k] = state.company.kpis[k];
  return out;
}

/** Code-side tripwire status: conditions are evaluated, never guessed. */
export function evaluateTripwires(tripwires: readonly Tripwire[], state: WorldState, prev?: WorldState): Tripwire[] {
  return tripwires.map((t) => {
    if (!t.condition) return t;
    let hit = false;
    try {
      hit = evaluateCondition(t.condition, state, prev);
    } catch {
      return t;
    }
    return { ...t, status: hit ? "tripped" : t.status === "tripped" ? "warning" : "ok" };
  });
}

const MEMO_LINES = 4;

function appendMemo(prev: string, line: string): string {
  const lines = prev.split("\n").filter(Boolean);
  lines.push(line);
  return lines.slice(-MEMO_LINES).join("\n");
}

function scribeMock(ctx: AgentContext<ScribeInput>): Scribe {
  const s = ctx.state;
  const { move, world } = ctx.input;
  const round = s.meta.round;
  const reactions = world?.reactions ?? [];
  const acted = reactions.filter((r) => r.action !== "ignore");
  const keyEvents = s.eventLog.filter((e) => e.round === (ctx.input.prevState?.meta.round ?? round) && e.type !== "consistency").slice(-5).map((e) => e.title);
  const summaryText = [
    move ? `${s.meta.quarterLabel}: ${stripDot(move.title)}.` : `${s.meta.quarterLabel}.`,
    acted.length ? `${joinList(acted.slice(0, 4).map((r) => r.title))}.` : "No stakeholder made a visible move.",
    world ? `Outcome: ${stripDot(world.title)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const actorMemos: Record<string, string> = {};
  for (const r of reactions) {
    if (!hasOwnKey(s.actors, r.actorId)) continue;
    // Each actor remembers its own action plus the public actions of others.
    const seen = reactions.filter((x) => x.actorId !== r.actorId && x.visibility === "public" && x.action !== "ignore").map((x) => x.title);
    const line = `${s.meta.quarterLabel}: ${r.action === "ignore" ? "held course" : stripDot(r.title)}${seen.length ? `; saw ${joinList(seen.slice(0, 2))}` : ""}.`;
    actorMemos[r.actorId] = appendMemo(s.actors[r.actorId].memo, line);
  }
  const tripwires = evaluateTripwires(s.tripwires, s, ctx.input.prevState);
  const known = new Set(tripwires.map((t) => t.signal));
  for (const m of s.mechanisms) {
    for (const th of m.thresholds ?? []) {
      const signal = `${m.title}: ${th.metric}`;
      if (known.has(signal) || tripwires.length >= s.tripwires.length + 2) continue;
      known.add(signal);
      tripwires.push({
        id: `tw-${m.id}-${th.metric.replace(/[^a-zA-Z0-9]+/g, "-")}`,
        signal,
        source: "Simulation mechanism; monitor the matching real-world indicator",
        threshold: `${th.metric} ${th.direction} ${th.value}`,
        frequency: "quarterly",
        revisitDecision: th.description,
        status: "ok",
        condition: { path: th.metric, op: th.direction === "above" ? ">" : "<", value: th.value },
      });
    }
  }
  const prevSummary = s.memory.summary ? `${s.memory.summary.split("\n").slice(-3).join("\n")}\n` : "";
  return {
    summary: `${prevSummary}${summaryText}`.trim(),
    digest: {
      round,
      quarterLabel: s.meta.quarterLabel,
      moveTitle: move?.title ?? "No move",
      worldTitle: world?.title ?? "",
      summary: summaryText,
      keyEvents,
      kpis: digestKpis(s),
    },
    actorMemos,
    tripwires,
  };
}

export function createScribeAgent(): AgentDef<ScribeInput, Scribe> {
  return {
    id: "scribe",
    role: "scribe",
    title: card.title,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "NEXT_ROUND",
    outputSchema: ScribeSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: ScribeSchema,
        viewers: [{ type: "white", actorId: "scribe" }],
        retrieverId: "scribe",
        task:
          "Compress the round into memory: a running summary (≤ 5 sentences), a digest of this round, a new private memo for each actor that reacted " +
          "(only what that actor could observe: its own action and public actions), and the updated tripwires.",
        sections: [
          { title: "MOVE", body: ctx.input.move ? `${ctx.input.move.title}: ${ctx.input.move.rationale}` : "(none)" },
          { title: "CHOSEN WORLD", body: ctx.input.world ? JSON.stringify({ title: ctx.input.world.title, reactions: ctx.input.world.reactions.map((r) => ({ actorId: r.actorId, title: r.title, visibility: r.visibility })) }) : "(none)" },
          { title: "CURRENT TRIPWIRES", body: JSON.stringify(ctx.state.tripwires) },
        ],
      });
    },
    mock: (ctx) => scribeMock(ctx),
    finalize(output, ctx) {
      const warnings: string[] = [];
      const s = ctx.state;
      const actorMemos: Record<string, string> = {};
      for (const [id, memo] of Object.entries(output.actorMemos)) {
        if (hasOwnKey(s.actors, id)) actorMemos[id] = memo.slice(0, 1200);
        else warnings.push(`scribe: memo for unknown actor "${id}" dropped`);
      }
      // Numbers win: digest KPIs and round labels from the state; tripwire status from conditions.
      const digest = { ...output.digest, round: s.meta.round, quarterLabel: s.meta.quarterLabel, kpis: digestKpis(s) };
      const tripwires = evaluateTripwires(output.tripwires, s, ctx.input.prevState);
      return { output: { ...output, digest, actorMemos, tripwires }, warnings };
    },
    describe: (o) => ({ summary: `Scribe: ${o.digest.summary.slice(0, 140)}; ${Object.keys(o.actorMemos).length} memo(s), ${o.tripwires.length} tripwire(s)`, effectsCount: 0 }),
  };
}
