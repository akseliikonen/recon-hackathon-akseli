/**
 * PROMPT §10 calibrator, as amended by U4 (honesty rule): its output is
 * `FutureWorld.estimatedLikelihood` = "estimated likelihood (uncalibrated)". It is never shown or
 * named as a probability.
 *
 * Inputs per world:
 * - pSim: the world's `simShare` (share of sampled trajectories; replaces the Director's raw numbers),
 *   normalised over the worlds. In mock mode an optional seeded RNG adds multiplicative noise.
 * - pPrior (heuristic): product of the industry pack base rates of the world's reactions
 *   (matched by reactionType and, if the base rate lists actor types, the actor's type) × the
 *   `chancePerRound` of the pack surprises it contains. Reactions/surprises without a base rate are
 *   neutral. Worlds with no matched base rate have no prior.
 *
 * Blend: priors are rescaled to the sim mass of the worlds that have one (so worlds without priors
 * are not distorted), then p = llmWeight × pSim + priorWeight × pPrior (no prior → p = pSim).
 * Constraints: each world in [minShare, maxShare], the Critical Risk world ≥ criticalRiskFloor,
 * sum = 1, solved as p_i = clamp(λ × raw_i, lo_i, hi_i) with λ found by bisection (keeps the
 * ratios of unclamped worlds). Display: whole percents by largest remainder (sum stays 100).
 */
import { DEFAULTS } from "../config";
import type { Rng } from "../rng";
import type { ActorType, FutureWorld, GameContext } from "../types";

export interface CalibrateOptions {
  llmWeight?: number;
  priorWeight?: number;
  minShare?: number;
  maxShare?: number;
  criticalRiskFloor?: number;
  /** Mock mode: seeded multiplicative noise on pSim. */
  rng?: Rng;
  /** Noise standard deviation (relative), default 0.15. */
  noiseSd?: number;
}

export interface CalibrationDetail {
  worldId: string;
  pSim: number;
  /** Raw product of the matched base rates (before rescaling); undefined when none matched. */
  pPrior?: number;
  hasPrior: boolean;
  blended: number;
  estimatedLikelihood: number;
}

const isCritical = (w: FutureWorld) => w.isCriticalRisk || w.kind === "critical_risk";

function actorTypes(ctx: GameContext): Map<string, ActorType> {
  const m = new Map<string, ActorType>();
  const defs = [
    ...ctx.industry.competitors,
    ...ctx.industry.customerSegments,
    ...ctx.industry.partnerTypes,
    ...ctx.industry.otherActors,
    ...ctx.country.stakeholders,
    ...ctx.company.stakeholders,
  ];
  for (const d of defs) m.set(d.id, d.type);
  return m;
}

/** Base-rate prior of a world (see header); undefined when no base rate applies. */
export function priorFor(world: FutureWorld, ctx: GameContext, types: Map<string, ActorType> = actorTypes(ctx)): number | undefined {
  let prior = 1;
  let matched = false;
  for (const r of world.reactions) {
    const type = types.get(r.actorId);
    const rates = ctx.industry.baseRates.filter(
      (b) => b.reactionType === r.reactionType && (!b.actorTypes || b.actorTypes.length === 0 || (type !== undefined && b.actorTypes.includes(type))),
    );
    if (rates.length === 0) continue;
    prior *= rates.reduce((s, b) => s + b.rate.value, 0) / rates.length;
    matched = true;
  }
  for (const id of world.surpriseIds ?? []) {
    const s = ctx.industry.surprises.find((x) => x.id === id);
    if (!s) continue;
    prior *= s.chancePerRound.value;
    matched = true;
  }
  return matched ? prior : undefined;
}

/**
 * Values summing to 1 with lo_i ≤ p_i ≤ hi_i, p_i = clamp(λ × raw_i, lo_i, hi_i).
 * Infeasible bounds are relaxed (Σlo > 1 → lo scaled down; Σhi < 1 → hi raised to 1/n).
 */
export function constrainShares(raw: number[], lo: number[], hi: number[]): number[] {
  const n = raw.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  let L = lo.map((x) => Math.max(0, x));
  const sumLo = L.reduce((a, b) => a + b, 0);
  if (sumLo > 1) L = L.map((x) => x / sumLo);
  const H = hi.map((x, i) => Math.max(x, L[i], 1 / n));
  const r = raw.map((x) => (Number.isFinite(x) && x > 0 ? x : 1e-12));
  const total = (lam: number) => r.reduce((s, x, i) => s + Math.min(H[i], Math.max(L[i], lam * x)), 0);
  let a = 0;
  let b = 1;
  while (total(b) < 1 && b < 1e30) b *= 2;
  for (let k = 0; k < 200; k++) {
    const m = (a + b) / 2;
    if (total(m) < 1) a = m;
    else b = m;
  }
  const p = r.map((x, i) => Math.min(H[i], Math.max(L[i], b * x)));
  // Remove the tiny bisection residual from a world strictly inside its bounds.
  const residual = 1 - p.reduce((s, x) => s + x, 0);
  const inside = p.map((x, i) => ({ x, i })).filter(({ x, i }) => x + residual >= L[i] && x + residual <= H[i]);
  if (inside.length > 0) {
    const j = inside.reduce((best, c) => (c.x > best.x ? c : best)).i;
    p[j] += residual;
  }
  return p;
}

/** Whole percents (largest remainder, ties to the earlier index) that sum to 100. */
export function displayPercents(values: number[]): number[] {
  if (values.length === 0) return [];
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map((x) => Math.floor(x + 1e-9));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ frac: x - floors[i], i })).sort((p, q) => q.frac - p.frac || p.i - q.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) floors[order[k].i] += 1;
  return floors;
}

export function calibrationDetails(worlds: FutureWorld[], ctx: GameContext, opts: CalibrateOptions = {}): CalibrationDetail[] {
  const C = DEFAULTS.calibrator;
  const llmW = opts.llmWeight ?? C.llmWeight;
  const priorW = opts.priorWeight ?? C.priorWeight;
  const wSum = llmW + priorW || 1;
  const minShare = opts.minShare ?? C.minShare;
  const maxShare = opts.maxShare ?? C.maxShare;
  const floor = opts.criticalRiskFloor ?? C.criticalRiskFloor;
  const n = worlds.length;
  if (n === 0) return [];

  let sim = worlds.map((w) => Math.max(0, w.simShare));
  if (opts.rng) {
    const rng = opts.rng;
    const sd = opts.noiseSd ?? 0.15;
    sim = sim.map((x) => x * Math.max(0.05, 1 + rng.normal(0, sd)));
  }
  const simTotal = sim.reduce((a, b) => a + b, 0);
  const pSim = simTotal > 0 ? sim.map((x) => x / simTotal) : sim.map(() => 1 / n);

  const types = actorTypes(ctx);
  const priors = worlds.map((w) => priorFor(w, ctx, types));
  const withPrior = priors.map((p) => p !== undefined);
  const priorSum = priors.reduce<number>((s, p) => s + (p ?? 0), 0);
  const simMassWithPrior = pSim.reduce((s, x, i) => s + (withPrior[i] ? x : 0), 0);
  const blended = pSim.map((x, i) => {
    const p = priors[i];
    if (p === undefined || priorSum <= 0) return x;
    const rescaled = (p / priorSum) * simMassWithPrior;
    return (llmW * x + priorW * rescaled) / wSum;
  });

  const lo = worlds.map((w) => (isCritical(w) ? Math.max(minShare, floor) : minShare));
  const hi = worlds.map(() => maxShare);
  const final = constrainShares(blended, lo, hi);
  return worlds.map((w, i) => ({
    worldId: w.id,
    pSim: pSim[i],
    pPrior: priors[i],
    hasPrior: withPrior[i],
    blended: blended[i],
    estimatedLikelihood: final[i],
  }));
}

/** Returns new worlds with `estimatedLikelihood` set (full precision; use `displayPercents` to show). */
export function calibrate(worlds: FutureWorld[], ctx: GameContext, opts: CalibrateOptions = {}): FutureWorld[] {
  const details = calibrationDetails(worlds, ctx, opts);
  return worlds.map((w, i) => ({ ...structuredClone(w), estimatedLikelihood: details[i].estimatedLikelihood }));
}
