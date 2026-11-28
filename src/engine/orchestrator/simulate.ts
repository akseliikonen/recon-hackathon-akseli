// Deterministic application of one realised trajectory (reactions + surprises + macro drift)
// on the post-move state, then the quarter close. Used by the sampler and by chooseWorld, so
// the chosen world's state is exactly the state the sampler scored.
import { advanceQuarter, recomputeDerived, runScheduledActions, type ApplyEffectsFn } from "../model";
import { applyEffects, expireTemporaryEffects } from "../world";
import type { ActorReaction, Effect, GameContext, WorldState } from "../types";

/** The real applyEffects, recomputing derived KPIs after every call. */
export const leverApplyEffects: ApplyEffectsFn = (state, effects, ctx, opts) =>
  applyEffects(state, effects, ctx, { ...opts, recompute: recomputeDerived });

export const LEVER_DEPS = { applyEffects: leverApplyEffects };

export interface RealisedSurprise {
  id: string;
  title: string;
  effects: Effect[];
}

export interface SimulateInput {
  reactions: readonly ActorReaction[];
  surprises: readonly RealisedSurprise[];
  macroDrift: readonly Effect[];
}

export interface SimulateResult {
  /** State during the decision quarter, after all reactions (before the quarter close). */
  inQuarter: WorldState;
  /** State at the start of the next quarter (what the child node holds). */
  next: WorldState;
  warnings: string[];
}

/** Applies a trajectory and closes the quarter. Pure: never mutates `postMove`. */
export function simulateTrajectory(postMove: WorldState, input: SimulateInput, ctx: GameContext): SimulateResult {
  let s = postMove;
  const warnings: string[] = [];
  const round = s.meta.round;
  for (const r of input.reactions) {
    if (r.effects.length === 0) continue;
    const res = applyEffects(s, r.effects, ctx, {
      source: r.actorId,
      actorId: r.actorId,
      wave: r.wave + 1,
      round,
      title: r.title,
      description: r.description,
      visibility: r.visibility,
      logConsistency: false,
    });
    s = res.state;
  }
  for (const sp of input.surprises) {
    if (sp.effects.length === 0) continue;
    s = applyEffects(s, sp.effects, ctx, { source: "surprise", type: "surprise", round, title: sp.title, logConsistency: false }).state;
  }
  if (input.macroDrift.length) {
    s = applyEffects(s, [...input.macroDrift], ctx, { source: "environment", round, title: "Macro drift", logConsistency: false }).state;
  }
  s = recomputeDerived(s, ctx);
  const inQuarter = s;
  let n = advanceQuarter(s, ctx);
  n = expireTemporaryEffects(n);
  const sched = runScheduledActions(n, ctx, LEVER_DEPS);
  warnings.push(...sched.warnings);
  n = recomputeDerived(sched.state, ctx);
  return { inQuarter, next: n, warnings };
}

/**
 * Carries a future forward `quarters` more quarters with no further reactions, so persistent
 * consequences (store ramp-up, competitor posture, cost changes) show up in the KPIs the Analyst
 * reads. Deterministic; used for analysis only (the child node keeps `next`).
 */
export function projectHorizon(next: WorldState, ctx: GameContext, quarters = 3): WorldState {
  let s = next;
  for (let q = 0; q < quarters; q++) {
    s = advanceQuarter(s, ctx);
    s = expireTemporaryEffects(s);
    s = recomputeDerived(runScheduledActions(s, ctx, LEVER_DEPS).state, ctx);
  }
  return s;
}
