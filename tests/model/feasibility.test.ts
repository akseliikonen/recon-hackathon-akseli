import { describe, expect, it } from "vitest";
import { checkFeasibility } from "../../src/engine/model/feasibility";
import { applyMove } from "../../src/engine/model/levers";
import { recomputeDerived } from "../../src/engine/model/stateModel";
import { AssumptionSchema } from "../../src/engine/schemas";
import type { LeverAction, Move, WorldState } from "../../src/engine/types";
import { testContext, testWorldState } from "../fixtures";
import { testApplyEffects } from "./applyHelper";

const ctx = testContext();
const move = (actions: LeverAction[], id = "m-f"): Move => ({ id, title: "Feasibility test", posture: "attack", actions, rationale: "", source: "player_custom" });
const a = (lever: LeverAction["lever"], action: string, params: LeverAction["params"] = {}): LeverAction => ({ lever, action, params, timing: "now" });

function relaxed(): WorldState {
  // Generous management bandwidth so only the dimension under test trips.
  return recomputeDerived(testWorldState(), ctx);
}
const roomyCtx = () => {
  const c = testContext();
  c.company.management.bandwidth.value = 10;
  c.company.management.capexCapacityQ.value = 100_000_000;
  return c;
};

describe("checkFeasibility", () => {
  it("a modest pilot with roomy bandwidth is feasible with no warnings", () => {
    const c = roomyCtx();
    const r = checkFeasibility(recomputeDerived(testWorldState(), c), move([a("capacity", "open_stores", { n: 2, city: "alpha-city" })]), c);
    expect(r).toMatchObject({ feasible: true, warnings: [], requiredAssumptions: [] });
  });

  it("a cash shortfall gives a warning and a financing assumption, not a block", () => {
    const c = roomyCtx();
    const s = recomputeDerived(testWorldState(), c);
    const m = move([a("capacity", "open_stores", { n: 10, city: "alpha-city" })]);
    const r = checkFeasibility(s, m, c);
    expect(r.feasible).toBe(false);
    expect(r.issues.map((i) => i.kind)).toContain("cash");
    expect(r.warnings.some((w) => /cash/i.test(w))).toBe(true);
    const fin = r.requiredAssumptions.find((x) => x.category === "financing")!;
    expect(fin.confidence).toBe("assumption");
    expect(fin.text).toMatch(/financing/i);
    expect(Number(fin.value)).toBeGreaterThan(0);
    expect(AssumptionSchema.safeParse(fin).success).toBe(true);
    // not blocked: the move still applies
    const applied = applyMove(s, m, c, { applyEffects: testApplyEffects });
    expect(applied.state.company.kpis.storesPipeline).toBe(10);
  });

  it("financing in the same move removes the cash issue", () => {
    const c = roomyCtx();
    const r = checkFeasibility(
      recomputeDerived(testWorldState(), c),
      move([a("capacity", "open_stores", { n: 10, city: "alpha-city" }), a("finance", "raise_capital", { amount: 20_000_000 })]),
      c,
    );
    expect(r.issues.map((i) => i.kind)).not.toContain("cash");
  });

  it("a shortfall beyond debt capacity is flagged separately", () => {
    const c = roomyCtx();
    c.company.financials.debtCapacity.value = 1_000_000;
    const r = checkFeasibility(recomputeDerived(testWorldState(), c), move([a("capacity", "open_stores", { n: 20, city: "alpha-city" })]), c);
    expect(r.issues.map((i) => i.kind)).toContain("debt_capacity");
  });

  it("logistics capacity", () => {
    const c = roomyCtx();
    c.company.financials.cash.value = 1e9;
    const s = recomputeDerived(testWorldState(), c);
    s.company.kpis.cash = 1e9;
    const r = checkFeasibility(s, move([a("capacity", "open_stores", { n: 14, city: "alpha-city" })]), c);
    expect(r.issues.map((i) => i.kind)).toEqual(["capacity"]);
    expect(r.requiredAssumptions[0].text).toMatch(/logistics/i);
    const withDc = checkFeasibility(s, move([a("capacity", "open_stores", { n: 14, city: "alpha-city" }), a("operations", "open_dc")]), c);
    expect(withDc.issues.map((i) => i.kind)).not.toContain("capacity");
  });

  it("management bandwidth (homeMarketStrain > 1)", () => {
    const s = relaxed();
    const r = checkFeasibility(s, move([a("capacity", "open_stores", { n: 3, city: "alpha-city" })]), ctx);
    expect(r.issues.map((i) => i.kind)).toContain("management");
    expect(r.requiredAssumptions.some((x) => x.category === "management")).toBe(true);
  });

  it("active regulatory flags linked to the move add warnings and assumptions", () => {
    const c = roomyCtx();
    c.industry.regulation.push({ id: "permit-freeze", area: "permits", title: "Retail permit moratorium", description: { value: "x", confidence: "placeholder", provenance: "assumption" }, flag: "permit_moratorium" });
    const s = recomputeDerived(testWorldState(), c);
    s.environment.regulatory.flags = ["permit_moratorium"];
    const r = checkFeasibility(s, move([a("capacity", "open_stores", { n: 1, city: "alpha-city" })]), c);
    expect(r.issues.map((i) => i.kind)).toEqual(["regulatory"]);
    expect(r.warnings[0]).toMatch(/permit moratorium/i);
    // an unrelated move (marketing) is not affected by a permits flag
    expect(checkFeasibility(s, move([a("marketing", "set_spend", { marketingQ: 1 })]), c).issues).toEqual([]);
  });

  it("passes through plan warnings (unknown actions, lead times) without making the move infeasible", () => {
    const c = roomyCtx();
    const r = checkFeasibility(recomputeDerived(testWorldState(), c), move([a("operations", "teleport", {})]), c);
    expect(r.feasible).toBe(true);
    expect(r.warnings.length).toBe(1);
    expect(r.requiredAssumptions.length).toBe(1);
  });

  it("an existing problem the move does not worsen is not blamed on the move", () => {
    const c = roomyCtx();
    const s = recomputeDerived(testWorldState(), c);
    s.company.kpis.cash = -5_000_000;
    expect(checkFeasibility(s, move([a("none", "keep_plan")]), c).issues).toEqual([]);
  });

  it("does not mutate its input and accepts an injected reducer", () => {
    const s = relaxed();
    const before = structuredClone(s);
    const m = move([a("capacity", "open_stores", { n: 3, city: "alpha-city" })]);
    const own = checkFeasibility(s, m, ctx);
    const injected = checkFeasibility(s, m, ctx, { applyEffects: testApplyEffects });
    expect(injected).toEqual(own);
    expect(s).toEqual(before);
  });
});

describe("checkFeasibility: deferred deals", () => {
  it("counts a next_quarter acquisition price against cash", () => {
    const c = roomyCtx();
    const s = recomputeDerived(testWorldState(), c);
    const m: Move = { ...move([]), actions: [{ lever: "partnership", action: "acquire_chain", params: { stores: 10, city: "beta-town" }, timing: "next_quarter" }] };
    const r = checkFeasibility(s, m, c);
    expect(r.issues.map((i) => i.kind)).toContain("cash");
  });
});
