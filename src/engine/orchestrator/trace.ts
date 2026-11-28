// Ordered agent trace for the UI animation (PROMPT §7: every step logs {agentId, wave, startedAt,
// summary, effectsCount}; U4: plus group and reactsTo edges for the network view).
//
// Timestamps come from an injected clock. Without one the recorder uses a deterministic counter
// (startedAt = 10 ms × step index), so mock runs are reproducible.
import type { AgentGroup, AgentTraceStep, Clock, Phase, ReactionTree } from "../types";

export type TraceGroup = AgentGroup | "system";

export interface TraceInput {
  agentId: string;
  role?: string;
  group?: TraceGroup;
  wave?: number;
  phase?: Phase;
  summary: string;
  effectsCount?: number;
  mode?: AgentTraceStep["mode"];
  actorIds?: string[];
  reactsTo?: string[];
  warnings?: string[];
  durationMs?: number;
  /** Override the clock (e.g. replaying a stored step). */
  startedAt?: number;
}

export interface TraceRecorder {
  /** Records a step; returns it (with id and startedAt filled in). */
  add(step: TraceInput): AgentTraceStep;
  /** Appends an existing step (e.g. from runAgent), re-numbering its id to keep the order unique. */
  push(step: AgentTraceStep): AgentTraceStep;
  steps(): AgentTraceStep[];
}

const STEP_MS = 10;

/** Deterministic default clock: 0, 10, 20, … ms. */
export function counterClock(start = 0): Clock {
  let t = start - STEP_MS;
  return {
    now: () => (t += STEP_MS),
    iso: () => `t+${Math.max(0, t)}ms`,
  };
}

export function createTraceRecorder(opts: { clock?: Clock; prefix?: string; start?: number } = {}): TraceRecorder {
  const clock = opts.clock ?? counterClock(opts.start ?? 0);
  const prefix = opts.prefix ?? "tr";
  const out: AgentTraceStep[] = [];
  const nextId = () => `${prefix}-${out.length}`;
  return {
    add(s) {
      const step: AgentTraceStep = {
        id: nextId(),
        agentId: s.agentId,
        ...(s.role ? { role: s.role } : {}),
        ...(s.group ? { group: s.group } : {}),
        wave: s.wave ?? 0,
        phase: s.phase ?? "UPDATE_WORLD",
        startedAt: s.startedAt ?? clock.now(),
        ...(s.durationMs !== undefined ? { durationMs: s.durationMs } : {}),
        summary: s.summary,
        effectsCount: s.effectsCount ?? 0,
        mode: s.mode ?? "mock",
        ...(s.actorIds?.length ? { actorIds: s.actorIds } : {}),
        ...(s.reactsTo?.length ? { reactsTo: s.reactsTo } : {}),
        ...(s.warnings?.length ? { warnings: s.warnings } : {}),
      };
      out.push(step);
      return step;
    },
    push(step) {
      const s = { ...structuredClone(step), id: nextId() };
      out.push(s);
      return s;
    },
    steps: () => structuredClone(out),
  };
}

/** Stable order for the animation: by wave, then startedAt, then original position. */
export function orderTrace(steps: readonly AgentTraceStep[]): AgentTraceStep[] {
  return steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.wave - b.s.wave || a.s.startedAt - b.s.startedAt || a.i - b.i)
    .map((x) => x.s);
}

/**
 * Replay steps for the actors of a stored reaction tree (no LLM call: used when "more futures"
 * re-samples, so the UI can still animate who reacted to whom). `reactsTo` = the actors whose
 * options an entry's options depend on (`requires` / `reactsTo` option ids).
 */
export function traceFromReactionTree(tree: ReactionTree, rec: TraceRecorder): AgentTraceStep[] {
  const ownerOf = new Map<string, string>();
  for (const w of tree.waves) for (const e of w.entries) for (const o of e.options) ownerOf.set(o.id, e.actorId);
  const added: AgentTraceStep[] = [];
  for (const w of [...tree.waves].sort((a, b) => a.wave - b.wave)) {
    for (const e of w.entries) {
      const refs = new Set<string>();
      for (const o of e.options) for (const id of [...(o.requires ?? []), ...(o.reactsTo ?? [])]) {
        const owner = ownerOf.get(id) ?? id;
        if (owner !== e.actorId) refs.add(owner);
      }
      added.push(
        rec.add({
          agentId: e.agentId,
          group: e.group,
          wave: w.wave,
          phase: "ACTORS_REACT",
          summary: `${e.actorId}: ${e.options.length} reaction options (stored)`,
          effectsCount: e.options.reduce((n, o) => n + o.effects.length, 0),
          mode: e.source === "llm" ? "live" : e.source,
          actorIds: [e.actorId],
          reactsTo: [...refs],
        }),
      );
    }
  }
  return added;
}
