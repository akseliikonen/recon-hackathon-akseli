// PROMPT §4.2 propagation: apply effects → recompute derived KPIs (injected) → trigger rules →
// new opportunities/threats + events. "Every change propagates and can create new possibilities."
import type { Effect, GameContext, WorldState } from "../types";
import { applyEffects, type ApplyOptions, type ApplyResult, type RecomputeFn } from "../world/effects";
import { updateOpportunities, type UpdateResult } from "./engine";

export interface PropagateOptions extends Omit<ApplyOptions, "recompute"> {
  /** The state model's recomputeDerived; omitted = derived KPIs left untouched. */
  recompute?: RecomputeFn;
}

export interface PropagateResult extends ApplyResult {
  opportunities: UpdateResult;
}

export function applyAndPropagate(state: WorldState, effects: readonly Effect[], ctx: GameContext, opts: PropagateOptions = {}): PropagateResult {
  const r = applyEffects(state, effects, ctx, opts);
  const opportunities = updateOpportunities(state, r.state, ctx, { clock: opts.clock });
  return { ...r, state: opportunities.state, opportunities };
}
