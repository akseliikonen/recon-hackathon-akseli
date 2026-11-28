// Calibration of the remaining placeholder economics to the Puuilo peer benchmark (evidence row
// puuilo-opening-payback: about 19 months of store EBITDA to recover EUR 1.8M per opening), checked with
// the REAL state model (src/engine/model), not the simplified model in economics.test.ts.
//   - a 3-store pilot at at-par pricing recovers its capex in 6-10 quarters after opening, and
//   - a national roll-out without financing still trips the cash gate within 4-6 quarters, and
//   - homeMarketStrain stays in believable bands (pilot 0.6-0.85, regional cluster 0.9-1.0, national > 1).
import { describe, expect, it } from "vitest";
import { bundle } from "../../data/bundle";
import { createFileProviders } from "../../src/engine/data";
import { applyMove } from "../../src/engine/model/levers";
import { advanceQuarter, modelBreakdown, recomputeDerived } from "../../src/engine/model/stateModel";
import { applyEffects } from "../../src/engine/world/effects";
import { buildInitialState } from "../../src/engine/world/initialState";
import type { GameContext, LeverAction, Move } from "../../src/engine/types";

const providers = createFileProviders(bundle);
const ctx: GameContext = {
  company: providers.companies.getCompany("thansen"),
  country: providers.countries.getCountry("FI"),
  industry: providers.countries.getIndustry("FI", "auto-retail"),
};
const deps = { applyEffects };

const move = (id: string, lever: LeverAction["lever"], action: string, params: LeverAction["params"]): Move => ({
  id, title: id, posture: "attack", rationale: "calibration", source: "player_custom", actions: [{ lever, action, params, timing: "now" }],
});
const open = (id: string, n: number, city: string) => move(id, "capacity", "open_stores", { n, city });
const marketing = (q: number) => move("mkt", "marketing", "set_spend", { marketingQ: q });
const price = (idx: number) => move("px", "price", "set_price_index", { priceIndex: idx });

interface Row { quarter: number; stores: number; ebit: number; storeEbitda: number; capex: number; cash: number }
function run(plan: (round: number) => Move[], quarters: number, startCash?: number): Row[] {
  let s = buildInitialState(ctx, 1);
  if (startCash !== undefined) s.company.kpis.cash = startCash;
  s = recomputeDerived(s, ctx);
  const rows: Row[] = [];
  for (let r = 0; r < quarters; r++) {
    for (const m of plan(r)) s = applyMove(s, m, ctx, deps).state;
    s = recomputeDerived(s, ctx);
    const b = modelBreakdown(s, ctx);
    const l = ctx.industry.levers;
    // Puuilo's measure is store-level: exclude country HQ staff and cost, and marketing.
    const storeEbitda = (b.storeRevenueQ * b.storeGmPct) / 100 + (b.onlineRevenueQ * b.grossMarginPct) / 100 - b.storeOpexQ - (b.staff - l.hqStaff.value) * l.staffCostPerHeadQ.value;
    rows.push({ quarter: r + 1, stores: b.storesOpen, ebit: s.company.kpis.ebitQ, storeEbitda, capex: s.company.kpis.capexThisQ, cash: s.company.kpis.cash });
    s = advanceQuarter(s, ctx);
  }
  return rows;
}

/** Quarters after the opening quarter (opening quarter = 1) until cumulative profit covers the capex invested. */
function payback(rows: Row[], key: "ebit" | "storeEbitda"): number | undefined {
  const invested = rows.reduce((n, r) => n + r.capex, 0);
  const openIdx = rows.findIndex((r) => r.stores > 0);
  let cum = 0;
  for (let i = 0; i < rows.length; i++) {
    cum += rows[i]![key];
    if (cum >= invested) return i - openIdx + 1;
  }
  return undefined;
}

describe("real state model: seed economics are calibrated to the Puuilo payback benchmark", () => {
  const pilot = run((r) => (r === 0 ? [open("pilot", 3, "tampere"), marketing(150_000)] : []), 20);

  it("a 3-store at-par pilot recovers its capex (company-level EBIT, incl. HQ and marketing) in 6-10 quarters after opening", () => {
    expect(pilot.reduce((n, r) => n + r.capex, 0)).toBe(3 * ctx.industry.levers.capexPerStore.value);
    const q = payback(pilot, "ebit");
    expect(q, "pilot never pays back in 20 quarters").toBeDefined();
    expect(q!).toBeGreaterThanOrEqual(6);
    expect(q!).toBeLessThanOrEqual(10);
  });

  it("at the store level (the benchmark's own measure) payback is about 19-27 months", () => {
    const q = payback(pilot, "storeEbitda");
    expect(q).toBeDefined();
    expect(q!).toBeGreaterThanOrEqual(5);
    expect(q!).toBeLessThanOrEqual(9);
  });

  it("the pilot still loses money first (no profit in the first quarter)", () => {
    expect(pilot[0]!.ebit).toBeLessThan(0);
  });

  it("a national roll-out (24 stores in 4 quarters, EUR 600k/Q marketing, price index 0.95) trips the EUR 8M cash gate in Q4-Q6 on EUR 45M group cash", () => {
    const cities = ["tampere", "helsinki-region", "turku", "oulu"];
    const rows = run((r) => (r < 4 ? [open("r" + r, 6, cities[r]!), ...(r === 0 ? [marketing(600_000), price(0.95)] : [])] : []), 10, ctx.company.financials.cash.value);
    const gate = (ctx.industry.triggerRules.find((t) => t.id === "cash-gate")!.when as { value: number }).value;
    const tripped = rows.find((r) => r.cash < gate);
    expect(tripped, "cash gate never trips").toBeDefined();
    expect(tripped!.quarter).toBeGreaterThanOrEqual(4);
    expect(tripped!.quarter).toBeLessThanOrEqual(6);
  });

  describe("homeMarketStrain bands (Sweden roll-out priority active)", () => {
    const peakStrain = (plan: (round: number) => Move[]) => {
      let s = recomputeDerived(buildInitialState(ctx, 1), ctx);
      expect(ctx.company.internalPriorities.some((p) => p.id === "sweden-rollout")).toBe(true);
      expect(s.company.kpis.homeMarketStrain).toBeLessThan(0.6); // before any entry move
      let peak = 0;
      for (let r = 0; r < 8; r++) {
        for (const m of plan(r)) s = applyMove(s, m, ctx, deps).state;
        s = recomputeDerived(s, ctx);
        peak = Math.max(peak, s.company.kpis.homeMarketStrain);
        s = advanceQuarter(s, ctx);
      }
      return peak;
    };

    it("a 3-store pilot peaks at 0.6-0.85 (no 'home market slipping' threat)", () => {
      const peak = peakStrain((r) => (r === 0 ? [open("pilot", 3, "tampere"), marketing(150_000)] : []));
      expect(peak).toBeGreaterThanOrEqual(0.6);
      expect(peak).toBeLessThanOrEqual(0.85);
    });

    it("a 6-store regional cluster peaks at 0.9-1.0", () => {
      const peak = peakStrain((r) => (r === 0 ? [open("cluster", 6, "tampere"), marketing(300_000)] : []));
      expect(peak).toBeGreaterThanOrEqual(0.9);
      expect(peak).toBeLessThanOrEqual(1.0);
    });

    it("a national roll-out (24 stores in 2 quarters) is clearly above 1", () => {
      const peak = peakStrain((r) => (r < 2 ? [open("nat" + r, 12, ["tampere", "turku"][r]!), ...(r === 0 ? [marketing(600_000)] : [])] : []));
      expect(peak).toBeGreaterThan(1.15);
    });
  });

  it("calibrated placeholders are labelled estimate/inferred and cite the benchmark; imported evidence values are untouched", () => {
    const l = ctx.industry.levers;
    for (const f of [l.rampCurve, l.matureRevenuePerStoreQ, ctx.industry.awareness.initial]) {
      expect(f.confidence).toBe("estimate");
      expect(f.provenance).toBe("inferred");
      expect(f.notes).toMatch(/calibrated to peer benchmark puuilo-opening-payback \(evidence\.json\)/i);
    }
    for (const f of [ctx.company.management.bandwidth, ctx.company.management.capexCapacityQ, ctx.industry.model.managementLoad.perStoreOpening]) {
      expect(f.confidence).toBe("estimate");
      expect(f.provenance).toBe("inferred");
      expect(f.notes).toMatch(/calibrated/i);
    }
    expect(l.capexPerStore.value).toBe(1_800_000); // Puuilo peer total, not tuned
    expect(ctx.country.taxes.vatPct.value).toBe(25.5);
    expect(ctx.company.homeMarkets.find((m) => m.countryCode === "SE")!.stores.value).toBe(36);
  });
});
