import { describe, expect, it } from "vitest";
import { WorldStateSchema } from "../../src/engine/schemas";
import { buildInitialState } from "../../src/engine/world/initialState";
import { quarterLabel, seasonFor } from "../../src/engine/world/calendar";
import { testContext, testWorldState } from "../fixtures";

describe("buildInitialState (World State 0)", () => {
  const ctx = testContext();
  const s = buildInitialState(ctx, 42, "Should Acme enter Testland at all?");

  it("is a valid WorldState", () => {
    const r = WorldStateSchema.safeParse(s);
    if (!r.success) throw r.error;
  });

  it("carries the strategic question, ids and calendar", () => {
    expect(s.meta).toMatchObject({
      round: 0,
      quarterLabel: "Q1 2027",
      phase: "BRIEFING",
      seed: 42,
      strategicQuestion: "Should Acme enter Testland at all?",
      companyId: "acme-retail",
      countryCode: "XA",
      industryId: "general-retail",
      startYear: 2027,
      startQuarter: 1,
    });
    expect(buildInitialState(ctx, 42).meta.strategicQuestion).toBe("How should Acme Retail enter Testland?");
    expect(s.environment.season).toBe("low");
    expect(s.market.seasonFactor).toBe(0.85);
  });

  it("matches the hand-built fixture world on the values seeded from the packs", () => {
    const f = testWorldState();
    expect(s.company.kpis).toEqual(f.company.kpis);
    expect(s.company.homeKpis).toEqual(f.company.homeKpis);
    expect(s.company.operating).toEqual(f.company.operating);
    expect(s.company.strategy).toEqual(f.company.strategy);
    expect(s.market).toEqual(f.market);
    expect(s.environment).toEqual(f.environment);
  });

  it("creates every stakeholder from the packs with incentives and data-defined visibility", () => {
    expect(Object.keys(s.actors).sort()).toEqual(["authority", "cfo", "comp-a", "comp-b", "landlords", "seg-convenience", "seg-value", "union"]);
    expect(s.actors["comp-a"]).toMatchObject({ type: "competitor", group: "red", visibility: "public", posture: "watchful" });
    expect(s.actors["comp-a"].kpis).toMatchObject({ stores: 80, priceIndex: 1, aggressiveness: 0.6, overlap: 0.7, marketSharePct: 35, revenueQ: 175_000_000 });
    expect(s.actors["comp-a"].resources).toEqual({ cash: 5_000_000 });
    expect(s.actors["comp-a"].incentives?.[0].text).toBe("Protect market share");
    expect(s.actors.landlords).toMatchObject({ type: "partner", kind: "landlord", visibility: "counterparty" });
    expect(s.actors.landlords.kpis).toMatchObject({ leverage: 0.6, dependency: 0.7 });
    expect(s.actors["seg-value"].kpis).toMatchObject({ demandSharePct: 60, priceSensitivity: 1.3, switchingPropensity: 0.4 });
    expect(s.actors.cfo).toMatchObject({ type: "internal", group: "blue_internal", visibility: "internal" });
    expect(s.actors.authority.kind).toBe("competition_authority");
  });

  it("turns entry defaults into editable assumptions with provenance", () => {
    const budget = s.company.assumptions.find((a) => a.id === "as-entryBudget");
    expect(budget).toMatchObject({ value: 15_000_000, owner: "player", editable: true, provenance: "assumption" });
    expect(s.company.assumptions.map((a) => a.id)).toContain("as-supplyChain");
  });

  it("logs its own creation and is deterministic", () => {
    expect(s.eventLog).toHaveLength(1);
    expect(s.eventLog[0]).toMatchObject({ type: "derived", source: "model", round: 0 });
    expect(buildInitialState(testContext(), 42, "Should Acme enter Testland at all?")).toEqual(s);
    expect(buildInitialState(testContext(), 7).meta.gameId).not.toBe(s.meta.gameId);
  });

  it("converts company money into the game currency", () => {
    const c = testContext();
    c.company.currency = "XHM";
    c.company.fxRates = { XTS: 2 };
    const t = buildInitialState(c, 1);
    expect(t.company.kpis.cash).toBe(30_000_000);
    expect(t.company.homeKpis.revenueQ).toBe(150_000_000);
    expect(t.environment.macro.fxVsHome).toBe(2);
  });

  it("calendar helpers", () => {
    expect(quarterLabel({ startYear: 2027, startQuarter: 3 }, 2)).toBe("Q1 2028");
    expect(seasonFor(ctx.industry, { startYear: 2027, startQuarter: 1 }, 3)?.seasonId).toBe("peak");
  });
});
