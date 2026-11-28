import { describe, expect, it } from "vitest";
import { CONDITIONAL_TTL_ROUNDS, LEVER_CATALOGUE, applyMove, planMove, runScheduledActions } from "../../src/engine/model/levers";
import { DERIVED_KPI_KEYS, advanceQuarter, modelBreakdown, recomputeDerived } from "../../src/engine/model/stateModel";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { LeverAction, Move, WorldState } from "../../src/engine/types";
import { testContext, testMove, testWorldState } from "../fixtures";
import { readPath, testApplyEffects } from "./applyHelper";

const ctx = testContext();
const deps = { applyEffects: testApplyEffects };

function move(actions: LeverAction[], id = "m-test"): Move {
  return { id, title: "Test move", posture: "attack", actions, rationale: "test", source: "player_custom" };
}
const act = (lever: LeverAction["lever"], action: string, params: LeverAction["params"] = {}, timing: LeverAction["timing"] = "now"): LeverAction => ({
  lever,
  action,
  params,
  timing,
});

function base(): WorldState {
  return recomputeDerived(testWorldState(), ctx);
}

/** A state with 4 mature stores in alpha-city (opened long ago). */
function operating(): WorldState {
  const s = testWorldState();
  s.company.footprint = [{ city: "alpha-city", stores: 4, openedRound: -8 }];
  return recomputeDerived(s, ctx);
}

describe("planMove", () => {
  it("is pure and deterministic", () => {
    const s = base();
    const before = structuredClone(s);
    const a = planMove(s, testMove(), ctx);
    expect(planMove(s, testMove(), ctx)).toEqual(a);
    expect(s).toEqual(before);
  });

  it("never targets derived KPIs (levers write inputs; the model recomputes)", () => {
    const derivedPaths = new Set(DERIVED_KPI_KEYS.map((k) => `company.kpis.${k}`));
    const s = operating();
    for (const entry of LEVER_CATALOGUE) {
      const plan = planMove(s, move([act(entry.lever, entry.action, entry.example ?? {})]), ctx);
      for (const e of plan.effects) {
        expect(derivedPaths.has(e.path), `${entry.lever}.${entry.action} → ${e.path}`).toBe(false);
        expect(e.path.startsWith("company.kpis.cash")).toBe(false);
      }
    }
  });

  it("every catalogue action plans without an 'unknown action' warning", () => {
    const s = operating();
    for (const entry of LEVER_CATALOGUE) {
      const plan = planMove(s, move([act(entry.lever, entry.action, entry.example ?? {})]), ctx);
      expect(plan.warnings.filter((w) => w.includes("not modelled")), `${entry.lever}.${entry.action}`).toEqual([]);
    }
  });
});

describe("capacity: opening stores", () => {
  it("raises capex and staff now and revenue later", () => {
    const s0 = base();
    const r = applyMove(s0, move([act("capacity", "open_stores", { n: 3, city: "alpha-city" })]), ctx, deps);
    const k = r.state.company.kpis;
    expect(k.capexThisQ).toBe(3 * 1_500_000);
    expect(k.capexCommitted).toBe(3 * 1_500_000);
    expect(k.staff).toBe(3 * 10 + 15);
    expect(k.staff).toBeGreaterThan(s0.company.kpis.staff);
    expect(k.storesPipeline).toBe(3);
    expect(k.storesOpen).toBe(0);
    expect(k.revenueQ).toBe(0);
    expect(r.state.company.pipeline[0]).toMatchObject({ city: "alpha-city", stores: 3, decidedRound: 0, opensRound: 1, sourceMoveId: "m-test" });

    const next = advanceQuarter(r.state, ctx);
    expect(next.company.kpis.storesOpen).toBe(3);
    expect(next.company.kpis.revenueQ).toBeGreaterThan(0);
    expect(next.company.kpis.capexThisQ).toBe(0);
    expect(next.company.kpis.cash).toBeLessThan(s0.company.kpis.cash - 4_000_000);
    expect(WorldStateSchema.safeParse(next).success).toBe(true);
  });

  it("respects the pack lead time (U7): a shorter request is clamped with a warning", () => {
    const plan = planMove(base(), move([act("capacity", "open_stores", { n: 1, city: "alpha-city", leadTimeQ: 0 })]), ctx);
    expect(plan.pipeline[0].opensRound).toBe(1);
    expect(plan.warnings.some((w) => /lead time/i.test(w))).toBe(true);
  });

  it("uses the entry mode lead time for the first opening", () => {
    const s = base();
    s.company.strategy.entryMode = "acquire";
    const plan = planMove(s, move([act("capacity", "open_stores", { n: 1, city: "alpha-city" })]), ctx);
    expect(plan.pipeline[0].opensRound).toBe(2);
    expect(plan.pipeline[0].capexPerStore).toBeCloseTo(1_500_000 * 0.3);
  });

  it("next_quarter timing books the capex next quarter (committed now)", () => {
    const r = applyMove(base(), move([act("capacity", "open_stores", { n: 2, city: "beta-town" }, "next_quarter")]), ctx, deps);
    expect(r.state.company.kpis.capexThisQ).toBe(0);
    expect(r.state.company.kpis.capexCommitted).toBe(3_000_000);
    expect(r.state.company.pipeline[0]).toMatchObject({ decidedRound: 1, opensRound: 2 });
    expect(advanceQuarter(r.state, ctx).company.kpis.capexThisQ).toBe(3_000_000);
  });

  it("an unknown city falls back to the first country city with a warning + assumption", () => {
    const plan = planMove(base(), move([act("location", "enter_city", { n: 1, city: "atlantis" })]), ctx);
    expect(plan.pipeline[0].city).toBe("alpha-city");
    expect(plan.warnings.some((w) => w.includes("atlantis"))).toBe(true);
    expect(plan.requiredAssumptions.length).toBeGreaterThan(0);
  });

  it("matches a city by name", () => {
    const plan = planMove(base(), move([act("location", "enter_city", { n: 1, city: "Beta Town" })]), ctx);
    expect(plan.pipeline[0].city).toBe("beta-town");
    expect(plan.warnings).toEqual([]);
  });

  it("opening a DC adds capex, a lease and logistics capacity", () => {
    const r = applyMove(base(), move([act("operations", "open_dc")]), ctx, deps);
    expect(r.state.company.operating.logisticsCapacityStores).toBe(12 + 40);
    expect(r.state.company.kpis.capexThisQ).toBe(8_000_000);
    expect(r.state.company.commitments.find((c) => c.kind === "lease")?.amountPerQ).toBe(500_000);
  });
});

describe("price lever", () => {
  it("a price cut lowers gross margin and raises competitiveness", () => {
    const s = operating();
    const before = modelBreakdown(s, ctx);
    const r = applyMove(s, move([act("price", "change_price", { pct: -5 })]), ctx, deps);
    const after = modelBreakdown(r.state, ctx);
    expect(r.state.company.kpis.priceIndex).toBeCloseTo(0.95);
    expect(r.state.company.kpis.grossMarginPct).toBeLessThan(s.company.kpis.grossMarginPct);
    expect(r.state.company.kpis.grossMarginPct).toBeCloseTo(40 - 5 * 0.8, 6);
    expect(after.competitiveness).toBeGreaterThan(before.competitiveness);
    expect(r.state.company.kpis.revenueQ).toBeGreaterThan(s.company.kpis.revenueQ);
  });

  it("price_cut / promotion / price_match / set_price_index", () => {
    const s = operating();
    expect(planMove(s, move([act("price", "price_cut", { pct: 10 })]), ctx).effects[0]).toMatchObject({ path: "company.kpis.priceIndex", op: "mul", value: 0.9 });
    const promo = planMove(s, move([act("price", "promotion", { pct: 10, rounds: 2 })]), ctx).effects[0];
    expect(promo).toMatchObject({ op: "mul", value: 0.9, durationRounds: 2 });
    s.actors["comp-a"].kpis.priceIndex = 0.94;
    expect(planMove(s, move([act("price", "price_match")]), ctx).effects[0]).toMatchObject({ op: "set", value: 0.94 });
    expect(planMove(s, move([act("price", "set_price_index", { priceIndex: 1.05 })]), ctx).effects[0]).toMatchObject({ op: "set", value: 1.05 });
  });

  it("set_positioning sets the preset price index; its GM delta replaces the price-cut effect", () => {
    const r = applyMove(operating(), move([act("price", "set_positioning", { positioning: "price_fighter" })]), ctx, deps);
    expect(r.state.company.strategy.positioning).toBe("price_fighter");
    expect(r.state.company.kpis.priceIndex).toBe(0.9);
    expect(r.state.company.kpis.grossMarginPct).toBeCloseTo(40 - 4, 6);
  });
});

describe("cash gate", () => {
  it("a large rollout drives cash negative; the recomputed state exposes what the cash-gate rule reads", () => {
    const s0 = base();
    const r = applyMove(s0, move([act("capacity", "open_stores", { n: 12, city: "alpha-city" })]), ctx, deps);
    expect(r.state.company.kpis.capexThisQ).toBe(18_000_000);
    const next = advanceQuarter(r.state, ctx);
    expect(next.company.kpis.cash).toBeLessThan(0);
    const rule = ctx.industry.triggerRules.find((t) => t.id === "cash-gate")!;
    const when = rule.when as { path: string; op: string; value: number };
    expect(when.op).toBe("<");
    expect(readPath(next, when.path) as number).toBeLessThan(when.value);
  });

  it("financing restores cash at the quarter close", () => {
    const r = applyMove(base(), move([act("capacity", "open_stores", { n: 12, city: "alpha-city" }), act("finance", "raise_capital", { amount: 10_000_000, ratePct: 6 })]), ctx, deps);
    expect(r.state.company.operating.financingQ).toBe(10_000_000);
    const loan = r.state.company.commitments.find((c) => c.kind === "financing")!;
    expect(loan.amount).toBe(10_000_000);
    expect(loan.amountPerQ).toBeCloseTo(150_000);
    expect(advanceQuarter(r.state, ctx).company.kpis.cash).toBeGreaterThan(0);
  });
});

describe("other levers", () => {
  it("marketing set_spend raises opex now and awareness after the quarter", () => {
    const s = operating();
    const r = applyMove(s, move([act("marketing", "set_spend", { marketingQ: 400_000 })]), ctx, deps);
    expect(r.state.company.operating.marketingQ).toBe(400_000);
    expect(r.state.company.kpis.opexQ).toBeCloseTo(s.company.kpis.opexQ + 400_000, 6);
    expect(advanceQuarter(r.state, ctx).company.kpis.awareness).toBeGreaterThan(advanceQuarter(s, ctx).company.kpis.awareness);
  });

  it("channel flags: enable / disable / set", () => {
    const s = operating();
    const on = applyMove(s, move([act("channel", "enable_channel", { channel: "e-commerce" })]), ctx, deps).state;
    expect(on.company.strategy.channels).toContain("ecommerce");
    expect(on.company.kpis.onlineRevenueQ).toBeGreaterThan(0);
    const off = applyMove(on, move([act("channel", "disable_channel", { channel: "ecommerce" })]), ctx, deps).state;
    expect(off.company.strategy.channels).not.toContain("ecommerce");
    const set = applyMove(s, move([act("channel", "set_channels", { channels: ["stores", "b2b"] })]), ctx, deps).state;
    expect(set.company.strategy.channels.sort()).toEqual(["b2b", "stores"]);
    const bad = planMove(s, move([act("channel", "enable_channel", { channel: "teleport" })]), ctx);
    expect(bad.effects).toEqual([]);
    expect(bad.warnings.length).toBe(1);
  });

  it("acquisition books the price and adds acquired (ramped) stores after the deal lead time", () => {
    const r = applyMove(base(), move([act("partnership", "acquire_chain", { stores: 5, city: "beta-town" })]), ctx, deps);
    expect(r.state.company.operating.acquisitionsQ).toBe(10_000_000);
    expect(r.state.company.pipeline[0]).toMatchObject({ stores: 5, acquired: true, opensRound: 2 });
    let s = advanceQuarter(r.state, ctx);
    expect(s.company.kpis.cash).toBeLessThan(r.state.company.kpis.cash - 10_000_000);
    s = advanceQuarter(s, ctx);
    expect(s.company.kpis.storesOpen).toBe(5);
    expect(modelBreakdown(s, ctx).storeRevenueQ).toBeGreaterThan(0);
  });

  it("supplier deal, landlord deal, private label, people levers move the right inputs", () => {
    const s = operating();
    const r = applyMove(
      s,
      move([
        act("partnership", "supplier_deal", { gmPct: 1.5 }),
        act("partnership", "landlord_deal", { rentPct: -10 }),
        act("assortment", "private_label", { pct: 2 }),
        act("people", "wage_change", { pct: 3 }),
        act("people", "hire_country_manager"),
      ]),
      ctx,
      deps,
    ).state;
    const op = r.company.operating;
    expect(op.termsSqueezePct).toBe(-1.5);
    expect(op.costMult).toBeCloseTo(1 - 0.1 * 0.35);
    expect(op.privateLabelPct).toBe(2);
    expect(op.wageMult).toBeCloseTo(1.03);
    expect(op.managementLoad).toBeLessThan(0);
    expect(r.company.kpis.grossMarginPct).toBeCloseTo(40 + 1.5 + 2, 6);
  });

  it("exit: close_stores shrinks the footprint and books the closure cost", () => {
    const s = operating();
    const r = applyMove(s, move([act("exit", "close_stores", { n: 2, city: "alpha-city" })]), ctx, deps);
    expect(r.state.company.kpis.storesOpen).toBe(2);
    expect(r.state.company.operating.extraCostsQ).toBe(800_000);
    const tooMany = planMove(s, move([act("exit", "close_stores", { n: 9 })]), ctx);
    expect(tooMany.warnings.some((w) => /only 4/.test(w))).toBe(true);
  });

  it("exit: withdraw_market closes everything and cancels the pipeline", () => {
    const s = applyMove(operating(), move([act("capacity", "open_stores", { n: 2, city: "beta-town" })], "m-open"), ctx, deps).state;
    const r = applyMove(s, move([act("exit", "withdraw_market")], "m-exit"), ctx, deps).state;
    expect(r.company.kpis.storesOpen).toBe(0);
    expect(r.company.kpis.storesPipeline).toBe(0);
    expect(r.company.kpis.capexThisQ).toBe(0);
  });

  it("finance freeze_capex cancels this quarter's unbooked openings", () => {
    const s = applyMove(base(), move([act("capacity", "open_stores", { n: 3, city: "alpha-city" })], "m-open"), ctx, deps).state;
    const r = applyMove(s, move([act("finance", "freeze_capex")], "m-freeze"), ctx, deps).state;
    expect(r.company.pipeline).toEqual([]);
    expect(r.company.kpis.capexThisQ).toBe(0);
  });

  it("timing delay pushes openings back; accelerate cannot beat the lead time", () => {
    const s = applyMove(base(), move([act("capacity", "open_stores", { n: 3, city: "alpha-city" })], "m-open"), ctx, deps).state;
    const d = applyMove(s, move([act("timing", "delay", { quarters: 2 })], "m-delay"), ctx, deps).state;
    expect(d.company.pipeline[0].opensRound).toBe(3);
    const a = planMove(s, move([act("timing", "accelerate", { quarters: 1 })], "m-acc"), ctx);
    expect(a.warnings.some((w) => /lead time/i.test(w))).toBe(true);
  });

  it("none / wait are no-ops", () => {
    const s = operating();
    const plan = planMove(s, move([act("none", "keep_plan"), act("timing", "wait_for_signal", { signal: "leader price" })]), ctx);
    expect(plan.effects).toEqual([]);
    expect(plan.pipeline).toEqual([]);
    expect(plan.warnings).toEqual([]);
  });
});

describe("unmodelled and deferred actions are recorded, not blocked", () => {
  it("unknown action → warning + low-confidence assumption; other actions still apply", () => {
    const r = applyMove(base(), move([act("operations", "teleport_inventory", { x: 1 }), act("marketing", "set_spend", { marketingQ: 100_000 })]), ctx, deps);
    expect(r.warnings.some((w) => w.includes("teleport_inventory"))).toBe(true);
    expect(r.requiredAssumptions[0]).toMatchObject({ confidence: "assumption" });
    expect(r.state.company.assumptions.some((a) => a.id === r.requiredAssumptions[0].id)).toBe(true);
    expect(r.state.company.operating.marketingQ).toBe(100_000);
  });

  it("conditional timing records a commitment instead of executing", () => {
    const r = applyMove(base(), { ...move([{ ...act("price", "price_cut", { pct: 5 }), timing: "conditional", condition: "leader cuts prices" }]) }, ctx, deps);
    expect(r.state.company.kpis.priceIndex).toBe(1);
    const c = r.state.company.commitments[0];
    expect(c.terms?.scheduled).toBe("conditional");
    expect(c.terms?.condition).toBe("leader cuts prices");
  });

  it("next_quarter non-store actions are scheduled and run by runScheduledActions", () => {
    const r = applyMove(base(), move([act("marketing", "set_spend", { marketingQ: 250_000 }, "next_quarter")]), ctx, deps);
    expect(r.state.company.operating.marketingQ).toBe(0);
    const early = runScheduledActions(r.state, ctx, deps);
    expect(early.executed).toEqual([]);
    const n = advanceQuarter(r.state, ctx);
    const run = runScheduledActions(n, ctx, deps);
    expect(run.executed).toHaveLength(1);
    expect(run.state.company.operating.marketingQ).toBe(250_000);
    expect(run.state.company.commitments[0].status).toBe("fulfilled");
    expect(runScheduledActions(run.state, ctx, deps).executed).toEqual([]);
  });
});

describe("applyMove bookkeeping", () => {
  it("logs one move event with the applied effects, tracks the active move, does not mutate input", () => {
    const s = base();
    const before = structuredClone(s);
    const r = applyMove(s, testMove(), ctx, deps);
    expect(s).toEqual(before);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ type: "move", source: "player", round: 0 });
    expect(r.state.eventLog.filter((e) => e.id === r.events[0].id)).toHaveLength(1);
    // the pilot overstretches the thin management team → internal strain event after the move
    expect(r.state.eventLog.some((e) => e.id === "ev-r0-home-strain")).toBe(true);
    expect(r.events[0].effects).toEqual(r.applied);
    expect(r.state.company.strategy.activeMoves.map((m) => m.id)).toEqual(["move-pilot"]);
  });

  it("reports effects the reducer rejected as warnings", () => {
    const rejecting = { applyEffects: testApplyEffects };
    const r = applyMove(base(), move([act("marketing", "set_spend", { marketingQ: 1 })]), ctx, {
      applyEffects: (st, effects, c, o) => {
        const out = rejecting.applyEffects(st, [], c, o);
        return { ...out, rejected: effects.map((effect) => ({ effect, reason: "not whitelisted" })) };
      },
    });
    expect(r.warnings.some((w) => w.includes("not whitelisted"))).toBe(true);
    expect(r.state.company.operating.marketingQ).toBe(0);
  });
});

describe("review fixes", () => {
  it("accelerate cannot beat a deal lead time (acquisition)", () => {
    const s = applyMove(base(), move([act("partnership", "acquire_chain", { stores: 5, city: "beta-town" })], "m-acq"), ctx, deps).state;
    expect(s.company.pipeline[0]).toMatchObject({ opensRound: 2, earliestOpensRound: 2 });
    const plan = planMove(s, move([act("timing", "accelerate", { quarters: 1 })], "m-acc"), ctx);
    expect(plan.structural).toEqual([]);
    expect(plan.warnings.some((w) => /lead time/i.test(w))).toBe(true);
  });

  it("accelerate cannot beat the entry-mode lead time of a first opening", () => {
    const s0 = base();
    s0.company.strategy.entryMode = "acquire";
    const s = applyMove(s0, move([act("capacity", "open_stores", { n: 2, city: "alpha-city" })], "m-open"), ctx, deps).state;
    expect(s.company.pipeline[0]).toMatchObject({ opensRound: 2, earliestOpensRound: 2 });
    const r = applyMove(s, move([act("timing", "accelerate", { quarters: 1 })], "m-acc"), ctx, deps).state;
    expect(r.company.pipeline[0].opensRound).toBe(2);
  });

  it("accelerate still works within the lead time after a delay", () => {
    const s = applyMove(base(), move([act("capacity", "open_stores", { n: 1, city: "alpha-city" })], "m-open"), ctx, deps).state;
    const d = applyMove(s, move([act("timing", "delay", { quarters: 2 })], "m-delay"), ctx, deps).state;
    const a = applyMove(d, move([act("timing", "accelerate", { quarters: 5 })], "m-acc"), ctx, deps).state;
    expect(a.company.pipeline[0].opensRound).toBe(1);
  });

  it("a next_quarter acquisition books its price next quarter, not at this quarter's close", () => {
    const s0 = base();
    const r = applyMove(s0, move([act("partnership", "acquire_chain", { stores: 5, city: "beta-town" }, "next_quarter")], "m-acq"), ctx, deps);
    expect(r.state.company.operating.acquisitionsQ).toBe(0);
    expect(r.state.company.operating.managementLoad).toBe(0);
    expect(r.state.company.pipeline[0]).toMatchObject({ decidedRound: 1, opensRound: 3 });
    const closed = advanceQuarter(r.state, ctx);
    const k = r.state.company.kpis;
    expect(closed.company.kpis.cash).toBeCloseTo(k.cash + k.ebitQ - k.capexThisQ, 6);
    const run = runScheduledActions(closed, ctx, deps);
    expect(run.executed).toHaveLength(1);
    expect(run.state.company.operating.acquisitionsQ).toBe(10_000_000);
    expect(runScheduledActions(run.state, ctx, deps).executed).toEqual([]);
  });

  it("untriggered conditional actions expire and never count as active load", () => {
    const m = move([{ ...act("price", "price_cut", { pct: 5 }), timing: "conditional", condition: "leader cuts" }], "m-cond");
    let s = applyMove(base(), m, ctx, deps).state;
    expect(s.company.strategy.activeMoves).toEqual([]);
    const c = s.company.commitments[0];
    expect(c.untilRound).toBe(CONDITIONAL_TTL_ROUNDS);
    for (let i = 0; i <= CONDITIONAL_TTL_ROUNDS; i++) s = advanceQuarter(s, ctx);
    expect(s.company.commitments[0].status).toBe("cancelled");
  });

  it("unknown actions do not count as active load", () => {
    const s = applyMove(base(), move([act("operations", "teleport", {})], "m-unk"), ctx, deps).state;
    expect(s.company.strategy.activeMoves).toEqual([]);
  });

  it("private actions go into an internal event, not the public move event", () => {
    const r = applyMove(
      base(),
      move([act("capacity", "open_stores", { n: 1, city: "alpha-city" }), act("finance", "raise_capital", { amount: 5_000_000 }), act("people", "wage_change", { pct: 2 })], "m-mix"),
      ctx,
      deps,
    );
    const pub = r.events.find((e) => e.visibility === "public")!;
    const priv = r.events.find((e) => e.visibility === "private")!;
    expect(pub.description).toContain("open_stores");
    expect(pub.description).not.toMatch(/raise_capital|wage_change/);
    expect(pub.effects.every((e) => !e.path.includes("financingQ") && !e.path.includes("wageMult"))).toBe(true);
    expect(priv.description).toMatch(/raise_capital/);
    expect(priv.effects.map((e) => e.path)).toEqual(["company.operating.financingQ", "company.operating.wageMult"]);
    expect(r.applied).toHaveLength(2);
    expect(r.state.eventLog.filter((e) => e.type === "move")).toHaveLength(2);
  });
});
