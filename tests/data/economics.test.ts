// Sanity check of the seed numbers with a deliberately simple version of the PROMPT 9 formulas
// (no competitor reactions, no online/B2B). The real state model lives in src/engine/model;
// this only guards that the pack parameters tell a believable story:
//   - a 3-store pilot takes several quarters to break even,
//   - a national rollout without financing trips the cash gate within ~4-6 quarters.
import { describe, expect, it } from "vitest";
import { bundle } from "../../data/bundle";
import { createFileProviders } from "../../src/engine/data";
import type { CompanyProfile, IndustryPack } from "../../src/engine/types";

const providers = createFileProviders(bundle);
const industry = providers.countries.getIndustry("FI", "auto-retail");
const company = providers.companies.getCompany("thansen");

interface Row { quarter: number; stores: number; revenueQ: number; ebitQ: number; cash: number }

function simulate(opts: {
  industry: IndustryPack;
  company: CompanyProfile;
  /** stores decided per quarter index (opens after openingLeadTimeQ). */
  decide: number[];
  marketingQ: number;
  priceIndex: number;
  quarters: number;
  pressure?: number;
}): Row[] {
  const { industry: ind, company: co } = opts;
  const l = ind.levers;
  const lead = l.openingLeadTimeQ.value;
  let awareness = ind.awareness.initial.value;
  let cash = co.financials.cash.value;
  let ages: number[] = [];
  const rows: Row[] = [];
  for (let t = 0; t < opts.quarters; t++) {
    const q = t % 4; // quarter 1 start
    const opening = opts.decide[t - lead] ?? 0;
    for (let i = 0; i < opening; i++) ages.push(0);
    const capex = (opts.decide[t] ?? 0) * l.capexPerStore.value;
    const aw = ind.awareness;
    const awEff = aw.effectMin.value + (aw.effectMax.value - aw.effectMin.value) * awareness;
    const npsEff = 1 + (ind.nps.sensitivity.value * ind.nps.initial.value) / 100;
    const comp = Math.min(ind.model.competitivenessMax.value, Math.max(ind.model.competitivenessMin.value, Math.pow(1 / opts.priceIndex, l.priceElasticity.value) * awEff * npsEff * (1 - (opts.pressure ?? 0.12))));
    const season = ind.seasonCalendar[q]!.seasonFactor.value;
    const ramp = l.rampCurve.value;
    const revenueQ = ages.reduce((n, a) => n + l.matureRevenuePerStoreQ.value * ramp[Math.min(a, ramp.length - 1)]! * comp * season, 0);
    const gm = ind.margin.baseGmPct.value - Math.max(0, 1 - opts.priceIndex) * 100 * ind.margin.priceCutGmSensitivity.value;
    const staff = ages.length * l.staffPerStore.value + l.hqStaff.value;
    const opex = ages.length * l.opexPerStoreQ.value + l.countryHqFixedCostQ.value + staff * l.staffCostPerHeadQ.value + opts.marketingQ;
    const ebitQ = (revenueQ * gm) / 100 - opex;
    cash += ebitQ - capex;
    rows.push({ quarter: t + 1, stores: ages.length, revenueQ, ebitQ, cash });
    awareness = awareness * (1 - aw.decayPerQ.value) + aw.maxGainPerQ.value * (1 - Math.exp(-opts.marketingQ / aw.saturationSpendQ.value));
    ages = ages.map((a) => a + 1);
  }
  return rows;
}

describe("seed economics are believable (simplified PROMPT 9 formulas)", () => {
  it("a 3-store pilot loses money first and turns profitable within a few quarters, not immediately", () => {
    const rows = simulate({ industry, company, decide: [3], marketingQ: 150_000, priceIndex: 1.0, quarters: 16 });
    const firstPositive = rows.find((r) => r.ebitQ > 0);
    expect(firstPositive, "pilot never turns profitable in 16 quarters").toBeDefined();
    // Calibrated to the Puuilo payback benchmark (data/README.md): profitable early, payback of the capex later.
    expect(firstPositive!.quarter).toBeGreaterThanOrEqual(3);
    expect(firstPositive!.quarter).toBeLessThanOrEqual(8);
    expect(rows[1]!.ebitQ).toBeLessThan(0);
    // The pilot never threatens the cash gate.
    expect(Math.min(...rows.map((r) => r.cash))).toBeGreaterThan(30_000_000);
    // Peak-season quarters carry the profit.
    const peaks = rows.filter((r) => r.quarter > 8 && industry.seasonCalendar[(r.quarter - 1) % 4]!.isPeak);
    expect(peaks.every((r) => r.ebitQ > 0)).toBe(true);
  });

  it("a national rollout (24 stores in 4 quarters) without financing trips the cash gate within 4-6 quarters", () => {
    const rows = simulate({ industry, company, decide: [6, 6, 6, 6], marketingQ: 600_000, priceIndex: 0.95, quarters: 10 });
    const gate = industry.triggerRules.find((r) => r.id === "cash-gate")!;
    const threshold = (gate.when as { value: number }).value;
    const tripped = rows.find((r) => r.cash < threshold);
    expect(tripped, "cash gate never trips").toBeDefined();
    expect(tripped!.quarter).toBeGreaterThanOrEqual(4);
    expect(tripped!.quarter).toBeLessThanOrEqual(6);
  });

  it("a price cut lowers gross margin per euro but raises competitiveness", () => {
    const base = simulate({ industry, company, decide: [3], marketingQ: 150_000, priceIndex: 1.0, quarters: 6 });
    const cut = simulate({ industry, company, decide: [3], marketingQ: 150_000, priceIndex: 0.9, quarters: 6 });
    expect(cut[5]!.revenueQ).toBeGreaterThan(base[5]!.revenueQ);
    expect(cut[5]!.ebitQ / cut[5]!.revenueQ).toBeLessThan(base[5]!.ebitQ / base[5]!.revenueQ);
  });

  it("store costs reconcile with the home-market reference economics", () => {
    const l = industry.levers;
    const finnishStoreCostAnnual = (l.opexPerStoreQ.value + l.staffPerStore.value * l.staffCostPerHeadQ.value) * 4;
    const home = company.storeEconomics;
    // Home reference: staff 11 x ~EUR 41k + opex excl. staff. Finnish four-wall cost must be in the same ballpark.
    const homeCostAnnual = home.opexPerStoreAnnual.value + home.staffPerStore.value * 41_000;
    expect(finnishStoreCostAnnual / homeCostAnnual).toBeGreaterThan(0.6);
    expect(finnishStoreCostAnnual / homeCostAnnual).toBeLessThan(1.1);
    // Group EBIT margin from the reference economics ~ the stated 7.5%.
    const gm = company.financials.grossMarginPct.value / 100;
    const ebitPerStore = home.revenuePerStoreAnnual.value * gm - homeCostAnnual;
    const margin = ebitPerStore / home.revenuePerStoreAnnual.value;
    expect(margin).toBeGreaterThan(0.05);
    expect(margin).toBeLessThan(0.1);
    expect(company.financials.ebitAnnual.value / company.financials.revenueAnnual.value).toBeCloseTo(0.075, 2);
  });

  it("the home-market strain at the start is below 1 and a national rollout pushes it above 1", () => {
    const m = industry.model.managementLoad;
    const base = company.internalPriorities.reduce((n, p) => n + p.managementLoad.value, 0);
    const bandwidth = company.management.bandwidth.value;
    const pilot = (base + m.entryBase.value + 3 * m.perStoreOpening.value + m.perActiveMove.value) / bandwidth;
    const national = (base + m.entryBase.value + 24 * m.perStoreOpening.value + 2 * m.perActiveMove.value) / bandwidth;
    expect(base / bandwidth).toBeLessThan(0.6);
    expect(pilot).toBeLessThan(0.8);
    expect(national).toBeGreaterThan(1.0);
  });

  it("the second company's economics are also believable (a 4-counter entry breaks even within ~3 years)", () => {
    const ind2 = providers.countries.getIndustry("FI", "industrial-supplies");
    const co2 = providers.companies.getCompany("generic-nordic-b2b");
    const rows = simulate({ industry: ind2, company: co2, decide: [4], marketingQ: 80_000, priceIndex: 1.0, quarters: 14 });
    const first = rows.find((r) => r.ebitQ > 0);
    expect(first).toBeDefined();
    expect(first!.quarter).toBeLessThanOrEqual(13);
  });
});
