import { describe, expect, it } from "vitest";
import { calibrate, calibrationDetails, constrainShares, displayPercents, priorFor } from "../../src/engine/model/calibrator";
import { createRng } from "../../src/engine/rng";
import { FutureWorldSchema } from "../../src/engine/schemas";
import type { ActorReaction, FutureWorld } from "../../src/engine/types";
import { testContext, testFutureWorld } from "../fixtures";

const reaction = (reactionType: string, actorId = "comp-a"): ActorReaction => ({
  ...testFutureWorld().reactions[0],
  actorId,
  reactionType,
  optionId: `${actorId}-${reactionType}`,
});

function world(id: string, simShare: number, reactions: ActorReaction[] = [], extra: Partial<FutureWorld> = {}): FutureWorld {
  return { ...testFutureWorld(), id, simShare, estimatedLikelihood: 0, reactions, kind: "other", isCriticalRisk: false, ...extra };
}

function ctxWithRates() {
  const c = testContext();
  c.industry.baseRates.push({ id: "br-open", reactionType: "open_nearby", description: "x", rate: { value: 0.2, confidence: "placeholder", provenance: "assumption" } });
  return c;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("priorFor", () => {
  it("multiplies the base rates of the reactions and listed surprises; undefined when none apply", () => {
    const c = ctxWithRates();
    expect(priorFor(world("a", 0.5, [reaction("price_match")]), c)).toBeCloseTo(0.6);
    expect(priorFor(world("b", 0.5, [reaction("price_match"), reaction("open_nearby", "comp-b")]), c)).toBeCloseTo(0.12);
    expect(priorFor(world("c", 0.5, [reaction("price_match")], { surpriseIds: ["supply-delay"] }), c)).toBeCloseTo(0.6 * 0.08);
    expect(priorFor(world("d", 0.5, [reaction("ignore")]), c)).toBeUndefined();
  });

  it("respects the base rate's actor types", () => {
    // br-price-match applies to competitors only; a customer price_match has no prior
    expect(priorFor(world("a", 0.5, [reaction("price_match", "seg-value")]), testContext())).toBeUndefined();
  });
});

describe("calibrate (PROMPT §10 as amended by U4)", () => {
  it("blends 0.6 × simShare + 0.4 × prior (priors rescaled to their worlds' sim mass); no prior → simShare", () => {
    const c = ctxWithRates();
    const out = calibrate([world("a", 0.5, [reaction("price_match")]), world("b", 0.3, [reaction("open_nearby", "comp-b")]), world("c", 0.2)], c);
    expect(out.map((w) => w.estimatedLikelihood)).toEqual([expect.closeTo(0.54, 10), expect.closeTo(0.26, 10), expect.closeTo(0.2, 10)]);
    expect(out.map((w) => w.simShare)).toEqual([0.5, 0.3, 0.2]);
  });

  it("without any priors returns the normalised sim shares", () => {
    const out = calibrate([world("a", 0.25), world("b", 0.15), world("c", 0.1)], testContext());
    expect(out.map((w) => w.estimatedLikelihood)).toEqual([expect.closeTo(0.5, 10), expect.closeTo(0.3, 10), expect.closeTo(0.2, 10)]);
  });

  it("bounds: each 3–60%, sum 100%, critical risk ≥ 5%", () => {
    const c = testContext();
    const out = calibrate(
      [world("a", 0.97, [reaction("price_match")]), world("b", 0.025), world("crit", 0.005, [], { kind: "critical_risk", isCriticalRisk: true })],
      c,
    );
    const p = out.map((w) => w.estimatedLikelihood);
    expect(sum(p)).toBeCloseTo(1, 12);
    for (const v of p) {
      expect(v).toBeGreaterThanOrEqual(0.03 - 1e-12);
      expect(v).toBeLessThanOrEqual(0.6 + 1e-12);
    }
    expect(out[2].estimatedLikelihood).toBeGreaterThanOrEqual(0.05 - 1e-12);
    expect(out[0].estimatedLikelihood).toBeCloseTo(0.6, 10);
  });

  it("holds the bounds for 3–5 worlds over many random inputs, and display percents sum to 100", () => {
    const rng = createRng("calibrator-test");
    const c = ctxWithRates();
    const types = ["price_match", "open_nearby", "ignore"];
    for (let t = 0; t < 300; t++) {
      const n = rng.int(3, 5);
      const ws = Array.from({ length: n }, (_, i) =>
        world(`w${i}`, rng.next() ** 3, rng.chance(0.6) ? [reaction(rng.pick(types))] : [], i === n - 1 ? { kind: "critical_risk", isCriticalRisk: true } : {}),
      );
      const out = calibrate(ws, c);
      const p = out.map((w) => w.estimatedLikelihood);
      expect(sum(p)).toBeCloseTo(1, 9);
      p.forEach((v) => expect(v).toBeGreaterThanOrEqual(0.03 - 1e-9));
      p.forEach((v) => expect(v).toBeLessThanOrEqual(0.6 + 1e-9));
      expect(p[n - 1]).toBeGreaterThanOrEqual(0.05 - 1e-9);
      const pct = displayPercents(p);
      expect(sum(pct)).toBe(100);
      pct.forEach((v) => expect(Number.isInteger(v)).toBe(true));
      pct.forEach((v) => expect(v).toBeGreaterThanOrEqual(3));
      pct.forEach((v) => expect(v).toBeLessThanOrEqual(60));
      expect(pct[n - 1]).toBeGreaterThanOrEqual(5);
      out.forEach((w) => expect(FutureWorldSchema.safeParse(w).success).toBe(true));
    }
  });

  it("edge cases: empty, one world, all-zero sim shares", () => {
    expect(calibrate([], testContext())).toEqual([]);
    expect(calibrate([world("a", 0.3)], testContext())[0].estimatedLikelihood).toBe(1);
    const out = calibrate([world("a", 0), world("b", 0), world("c", 0)], testContext());
    out.forEach((w) => expect(w.estimatedLikelihood).toBeCloseTo(1 / 3, 10));
  });

  it("does not mutate its input", () => {
    const ws = [world("a", 0.6), world("b", 0.4)];
    const before = structuredClone(ws);
    calibrate(ws, testContext());
    expect(ws).toEqual(before);
  });

  it("mock mode: seeded noise is deterministic and still bounded", () => {
    const ws = [world("a", 0.5), world("b", 0.3), world("c", 0.2, [], { kind: "critical_risk", isCriticalRisk: true })];
    const a = calibrate(ws, testContext(), { rng: createRng(42, "calibrator") });
    const b = calibrate(ws, testContext(), { rng: createRng(42, "calibrator") });
    expect(a).toEqual(b);
    expect(a.map((w) => w.estimatedLikelihood)).not.toEqual(calibrate(ws, testContext()).map((w) => w.estimatedLikelihood));
    expect(sum(a.map((w) => w.estimatedLikelihood))).toBeCloseTo(1, 12);
  });

  it("calibrationDetails explains each number and never uses the word 'probability'", () => {
    const d = calibrationDetails([world("a", 0.5, [reaction("price_match")]), world("b", 0.5)], testContext());
    expect(d[0]).toMatchObject({ worldId: "a", pSim: 0.5, pPrior: expect.closeTo(0.6, 10), hasPrior: true });
    expect(d[1].hasPrior).toBe(false);
    expect(JSON.stringify(d)).not.toMatch(/probabilit/i);
  });
});

describe("constrainShares / displayPercents", () => {
  it("keeps the ratios of unclamped values", () => {
    const p = constrainShares([0.9, 0.06, 0.04], [0.03, 0.03, 0.03], [0.6, 0.6, 0.6]);
    expect(p[0]).toBeCloseTo(0.6);
    expect(p[1] / p[2]).toBeCloseTo(1.5);
    expect(sum(p)).toBeCloseTo(1, 12);
  });

  it("largest-remainder rounding keeps the sum at 100", () => {
    expect(displayPercents([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
    expect(displayPercents([0.125, 0.125, 0.75])).toEqual([13, 12, 75]);
    expect(displayPercents([])).toEqual([]);
  });
});
