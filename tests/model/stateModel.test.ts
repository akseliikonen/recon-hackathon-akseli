import { describe, expect, it } from "vitest";
import {
  advanceQuarter,
  awarenessEffect,
  competitorPressure,
  marketingResponse,
  modelBreakdown,
  quarterLabelFor,
  rampFactor,
  recomputeDerived,
} from "../../src/engine/model/stateModel";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { WorldState } from "../../src/engine/types";
import { testContext, testWorldState } from "../fixtures";

const ctx = testContext();

function withStores(n: number, openedRound = 0): WorldState {
  const s = testWorldState();
  s.company.footprint = [{ city: "alpha-city", stores: n, openedRound }];
  return s;
}

describe("state model building blocks (§9)", () => {
  it("rampFactor follows the pack curve and holds the last value", () => {
    expect(rampFactor(0, ctx)).toBe(0.4);
    expect(rampFactor(2, ctx)).toBe(0.85);
    expect(rampFactor(3, ctx)).toBe(1);
    expect(rampFactor(12, ctx)).toBe(1);
    expect(rampFactor(-1, ctx)).toBe(0);
  });

  it("awarenessEffect interpolates effectMin..effectMax", () => {
    expect(awarenessEffect(0, ctx)).toBeCloseTo(0.5);
    expect(awarenessEffect(1, ctx)).toBeCloseTo(1.1);
  });

  it("marketingResponse saturates at maxGainPerQ", () => {
    expect(marketingResponse(0, ctx)).toBe(0);
    expect(marketingResponse(500_000, ctx)).toBeCloseTo(0.12 * (1 - Math.exp(-1)));
    expect(marketingResponse(1e12, ctx)).toBeCloseTo(0.12);
  });

  it("competitorPressure sums posture weight × aggressiveness × overlap and reacts to posture", () => {
    const s = testWorldState();
    expect(competitorPressure(s, ctx)).toBeCloseTo(0.05 * 0.6 * 0.7 + 0.05 * 0.4 * 0.5);
    s.actors["comp-a"].posture = "aggressive";
    expect(competitorPressure(s, ctx)).toBeCloseTo(0.25 * 0.6 * 0.7 + 0.05 * 0.4 * 0.5);
  });

  it("quarter labels roll over the year", () => {
    expect(quarterLabelFor(2027, 1, 0)).toEqual({ label: "Q1 2027", quarter: 1 });
    expect(quarterLabelFor(2027, 1, 5)).toEqual({ label: "Q2 2028", quarter: 2 });
    expect(quarterLabelFor(2027, 4, 1)).toEqual({ label: "Q1 2028", quarter: 1 });
  });
});

describe("recomputeDerived", () => {
  it("does not mutate its input and is idempotent", () => {
    const s = withStores(3);
    const before = structuredClone(s);
    const a = recomputeDerived(s, ctx);
    expect(s).toEqual(before);
    expect(recomputeDerived(a, ctx)).toEqual(a);
  });

  it("produces a schema-valid state", () => {
    const r = WorldStateSchema.safeParse(recomputeDerived(withStores(3), ctx));
    expect(r.success).toBe(true);
  });

  it("World State 0 (no presence) has no target-market revenue or costs", () => {
    const s = recomputeDerived(testWorldState(), ctx);
    expect(s.company.kpis.revenueQ).toBe(0);
    expect(s.company.kpis.opexQ).toBe(0);
    expect(s.company.kpis.staff).toBe(0);
    expect(s.company.kpis.grossMarginPct).toBe(40);
  });

  it("store revenue = mature × ramp × competitiveness × season × macro", () => {
    const s = recomputeDerived(withStores(2), ctx);
    const b = modelBreakdown(s, ctx);
    const expected = 2 * 1_200_000 * 0.4 * b.competitiveness * 0.85 * b.macroFactor;
    expect(b.storeRevenueQ).toBeCloseTo(expected, 6);
    expect(s.company.kpis.revenueQ).toBeCloseTo(expected, 6);
    expect(b.competitiveness).toBeGreaterThanOrEqual(0.3);
    expect(b.competitiveness).toBeLessThanOrEqual(1.6);
  });

  it("opex = stores × opexPerStoreQ (rent scaled by city) + staff cost + HQ + marketing + extra", () => {
    const s = withStores(2);
    s.company.operating.marketingQ = 100_000;
    s.company.operating.extraCostsQ = 50_000;
    const r = recomputeDerived(s, ctx);
    const rent = 300_000 * 0.35 * 1.3; // alpha-city rentIndex 1.3
    const other = 300_000 * 0.65;
    const staff = 2 * 10 + 15;
    expect(r.company.kpis.staff).toBe(staff);
    expect(r.company.kpis.opexQ).toBeCloseTo(2 * (rent + other) + staff * 9_500 + 400_000 + 100_000 + 50_000, 6);
    expect(r.company.kpis.ebitQ).toBeCloseTo((r.company.kpis.revenueQ * r.company.kpis.grossMarginPct) / 100 - r.company.kpis.opexQ, 6);
  });

  it("market share = revenue / market size and the shares are renormalised to 100", () => {
    const r = recomputeDerived(withStores(10, -10), ctx);
    expect(r.company.kpis.marketSharePct).toBeCloseTo((r.company.kpis.revenueQ / 500_000_000) * 100, 8);
    const shares = r.market.shares;
    expect(shares["acme-retail"]).toBeCloseTo(r.company.kpis.marketSharePct, 8);
    expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 8);
    expect(shares["comp-a"]).toBe(35);
  });

  it("e-commerce adds online revenue that grows with awareness", () => {
    const s = withStores(2);
    s.company.strategy.channels = ["stores", "ecommerce"];
    const low = recomputeDerived(s, ctx).company.kpis.onlineRevenueQ;
    s.company.kpis.awareness = 0.6;
    const high = recomputeDerived(s, ctx).company.kpis.onlineRevenueQ;
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    s.company.strategy.channels = ["stores"];
    expect(recomputeDerived(s, ctx).company.kpis.onlineRevenueQ).toBe(0);
  });

  it("B2B revenue ramps with store age when the channel is on", () => {
    const s = withStores(2);
    s.company.strategy.channels = ["stores", "b2b"];
    const r = recomputeDerived(s, ctx);
    expect(r.company.kpis.b2bRevenueQ).toBeGreaterThan(0);
    const later = withStores(2, -8);
    later.company.strategy.channels = ["stores", "b2b"];
    expect(recomputeDerived(later, ctx).company.kpis.b2bRevenueQ).toBeGreaterThan(r.company.kpis.b2bRevenueQ);
  });

  it("logistics capacity below the open stores lowers revenue (U7 capacity)", () => {
    const s = withStores(12, -10);
    const ok = recomputeDerived(s, ctx).company.kpis.revenueQ;
    s.company.operating.logisticsCapacityStores = 6;
    expect(recomputeDerived(s, ctx).company.kpis.revenueQ).toBeLessThan(ok);
  });

  it("clamps stock KPIs", () => {
    const s = testWorldState();
    s.company.kpis.awareness = 1.7;
    s.company.kpis.nps = -300;
    const r = recomputeDerived(s, ctx);
    expect(r.company.kpis.awareness).toBe(1);
    expect(r.company.kpis.nps).toBe(-100);
  });

  it("an optional staffing gap lowers revenue and staff costs", () => {
    const s = withStores(3, -10);
    const base = recomputeDerived(s, ctx).company.kpis;
    (s.company.operating as Record<string, number>).staffingGapPct = 0.2;
    const gap = recomputeDerived(s, ctx).company.kpis;
    expect(gap.revenueQ).toBeLessThan(base.revenueQ);
    expect(gap.opexQ).toBeLessThan(base.opexQ);
  });
});

describe("homeMarketStrain", () => {
  it("is (capex use + management load) / bandwidth and clamps to 0..1.5", () => {
    const s = recomputeDerived(testWorldState(), ctx);
    // capex use 3M / 6M = 0.5, load 0.4 / 1 → 0.5 × 0.5 + 0.5 × 0.4
    expect(s.company.kpis.homeMarketStrain).toBeCloseTo(0.45, 8);
    const big = testWorldState();
    big.company.pipeline = [{ id: "p1", city: "alpha-city", stores: 30, decidedRound: 0, opensRound: 1, capexPerStore: 1_500_000 }];
    expect(recomputeDerived(big, ctx).company.kpis.homeMarketStrain).toBe(1.5);
  });

  it("above 1 penalises the home KPIs and logs one internal event", () => {
    const s = testWorldState();
    s.company.pipeline = [{ id: "p1", city: "alpha-city", stores: 4, decidedRound: 0, opensRound: 1, capexPerStore: 1_500_000 }];
    const r = recomputeDerived(s, ctx);
    expect(r.company.kpis.homeMarketStrain).toBeGreaterThan(1);
    expect(r.company.homeKpis.strainPenaltyPct).toBeGreaterThan(0);
    expect(r.company.homeKpis.revenueQ).toBeLessThan(75_000_000);
    expect(r.company.homeKpis.rolloutPace).toBeLessThan(1);
    const evs = r.eventLog.filter((e) => e.type === "derived" && e.title.toLowerCase().includes("strain"));
    expect(evs).toHaveLength(1);
    expect(evs[0].visibility).toBe("private");
    // idempotent: recomputing again does not add a second event
    expect(recomputeDerived(r, ctx).eventLog).toHaveLength(r.eventLog.length);
  });

  it("at or below 1 leaves the home KPIs at their baseline", () => {
    const r = recomputeDerived(testWorldState(), ctx);
    expect(r.company.homeKpis.strainPenaltyPct).toBe(0);
    expect(r.company.homeKpis.revenueQ).toBe(75_000_000);
    expect(r.eventLog).toHaveLength(0);
  });
});

describe("advanceQuarter", () => {
  it("books the quarter's cash flow, moves the clock and the season", () => {
    const s = recomputeDerived(withStores(2), ctx);
    s.company.operating.financingQ = 1_000_000;
    const k = recomputeDerived(s, ctx).company.kpis;
    const n = advanceQuarter(s, ctx);
    expect(n.meta.round).toBe(1);
    expect(n.meta.quarterLabel).toBe("Q2 2027");
    expect(n.environment.season).toBe("normal");
    expect(n.market.seasonFactor).toBe(1);
    expect(n.company.kpis.cash).toBeCloseTo(k.cash + k.ebitQ - k.capexThisQ + 1_000_000, 6);
    expect(n.company.operating.financingQ).toBe(0);
    expect(n.market.sizeQ).toBeCloseTo(500_000_000 * (1 + 0.02 / 4), 4);
  });

  it("updates awareness = a × (1 − decay) + marketingResponse(marketingQ)", () => {
    const s = testWorldState();
    s.company.operating.marketingQ = 300_000;
    const n = advanceQuarter(s, ctx);
    expect(n.company.kpis.awareness).toBeCloseTo(0.05 * 0.9 + 0.12 * (1 - Math.exp(-300_000 / 500_000)), 10);
  });

  it("opens due pipeline stores into the footprint and keeps future ones", () => {
    const s = testWorldState();
    s.company.pipeline = [
      { id: "p1", city: "alpha-city", stores: 2, decidedRound: 0, opensRound: 1, capexPerStore: 1_500_000 },
      { id: "p2", city: "beta-town", stores: 1, decidedRound: 0, opensRound: 3, capexPerStore: 1_500_000 },
      { id: "p3", city: "beta-town", stores: 5, decidedRound: 0, opensRound: 1, capexPerStore: 450_000, acquired: true },
    ];
    const n = advanceQuarter(s, ctx);
    expect(n.company.pipeline.map((p) => p.id)).toEqual(["p2"]);
    expect(n.company.kpis.storesOpen).toBe(7);
    expect(n.company.kpis.storesPipeline).toBe(1);
    const acquired = n.company.footprint.find((f) => f.city === "beta-town")!;
    expect(rampFactor(n.meta.round - acquired.openedRound, ctx)).toBe(1);
    const fresh = n.company.footprint.find((f) => f.city === "alpha-city")!;
    expect(fresh.openedRound).toBe(1);
  });

  it("fulfils one-off capex commitments and expired commitments", () => {
    const s = testWorldState();
    s.company.commitments = [
      { id: "c1", kind: "capex", description: "DC", madeRound: 0, amount: 8_000_000, status: "active" },
      { id: "c2", kind: "lease", description: "DC lease", madeRound: 0, untilRound: 0, amountPerQ: 500_000, status: "active" },
      { id: "c3", kind: "lease", description: "Long lease", madeRound: 0, amountPerQ: 100_000, status: "active" },
    ];
    const r = recomputeDerived(s, ctx);
    expect(r.company.kpis.capexThisQ).toBe(8_000_000);
    const n = advanceQuarter(s, ctx);
    expect(n.company.commitments.map((c) => c.status)).toEqual(["fulfilled", "fulfilled", "active"]);
    expect(n.company.kpis.capexThisQ).toBe(0);
  });

  it("is deterministic and does not mutate its input", () => {
    const s = withStores(3);
    const before = structuredClone(s);
    expect(advanceQuarter(s, ctx)).toEqual(advanceQuarter(s, ctx));
    expect(s).toEqual(before);
  });
});

describe("macroFactor units (sensitivity per index point, no /100)", () => {
  it("consumer confidence 10 below baseline and rates +1 pt", async () => {
    const { macroFactor } = await import("../../src/engine/model/stateModel");
    const s = testWorldState();
    s.environment.macro.consumerConfidence = -10; // baseline 0
    expect(macroFactor(s, ctx)).toBeCloseTo(1 - 0.005 * 10, 12);
    s.environment.macro.interestRatePct = 3.5; // baseline 2.5
    expect(macroFactor(s, ctx)).toBeCloseTo(1 - 0.05 - 0.02, 12);
  });
});
