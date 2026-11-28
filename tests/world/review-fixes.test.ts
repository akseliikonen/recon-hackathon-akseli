// Regression tests for the Task 4 review findings (1–10).
import { describe, expect, it } from "vitest";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { Effect, WorldState } from "../../src/engine/types";
import { conditionPaths } from "../../src/engine/world/conditions";
import { validateProposal } from "../../src/engine/world/consistency";
import { applyEffects, expireTemporaryEffects } from "../../src/engine/world/effects";
import { expandPattern, getAtPath, isAllowedPath, setAtPath } from "../../src/engine/world/paths";
import { createRoot, getNode } from "../../src/engine/world/tree";
import { visibleStateFor } from "../../src/engine/world/visibility";
import { testContext, testWorldState } from "../fixtures";

const ctx = testContext();
const eff = (path: string, op: Effect["op"], value: number | string, extra: Partial<Effect> = {}): Effect => ({ path, op, value, reason: "test", ...extra });
const atRound = (s: WorldState, round: number): WorldState => ({ ...s, meta: { ...s.meta, round } });

describe("1. prototype pollution", () => {
  it("rejects __proto__ / constructor / prototype segments and never touches Object.prototype", () => {
    const r = applyEffects(
      testWorldState(),
      [
        eff("actors.__proto__.relationship", "add", 0.5),
        eff("actors.constructor.kpis.x", "set", 1),
        eff("market.shares.__proto__", "set", 1),
        eff("company.operating.prototype", "set", 1),
        eff("actors.$self.posture", "set", "aggressive"),
      ],
      ctx,
      { actorId: "__proto__" },
    );
    expect(r.applied).toEqual([]);
    expect(r.rejected).toHaveLength(5);
    expect(({} as Record<string, unknown>).relationship).toBeUndefined();
    expect(({} as Record<string, unknown>).posture).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("relationship");
  });

  it("path helpers only follow own properties", () => {
    const s = testWorldState();
    expect(getAtPath(s, "actors.__proto__")).toBeUndefined();
    expect(getAtPath(s, "actors.toString")).toBeUndefined();
    expect(setAtPath(s, "actors.__proto__.polluted", 1)).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(expandPattern(s, "actors.__proto__.posture")).toEqual([]);
    expect(isAllowedPath("actors.__proto__.posture")).toBe(false);
  });

  it("lookups by id don't resolve to prototype members", () => {
    const s = testWorldState();
    expect(visibleStateFor("competitor", "__proto__", s).self).toBeUndefined();
    expect(visibleStateFor("competitor", "constructor", s).viewer.visibility).toBe("public");
    const t = createRoot(s);
    expect(() => getNode(t, "__proto__")).toThrow();
    expect(() => getNode(t, "toString")).toThrow();
  });
});

describe("2. no visibility leak through event text", () => {
  it("a move touching company internals is private by default, so outsiders don't see it (or its budget)", () => {
    const s = testWorldState();
    const r = applyEffects(s, [eff("company.operating.marketingQ", "set", 777_777, { reason: "secret launch budget" })], ctx, {
      source: "player",
      type: "move",
      description: "Launch campaign with a 777,777 budget",
    });
    expect(r.event?.visibility).toBe("private");
    const v = visibleStateFor("competitor", "comp-a", r.state);
    expect(v.events.find((e) => e.id === r.event!.id)).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain("777");
    // The company itself still sees it.
    expect(visibleStateFor("internal", "cfo", r.state).events.find((e) => e.id === r.event!.id)?.description).toContain("777,777");
  });

  it("public-only effects stay public", () => {
    const r = applyEffects(testWorldState(), [eff("company.kpis.priceIndex", "set", 0.95)], ctx, { source: "player", type: "move" });
    expect(r.event?.visibility).toBeUndefined();
    expect(visibleStateFor("competitor", "comp-a", r.state).events.map((e) => e.id)).toContain(r.event!.id);
  });

  it("an explicitly public event with hidden effects gets its description rebuilt from the visible part", () => {
    const r = applyEffects(
      testWorldState(),
      [eff("company.kpis.priceIndex", "set", 0.95, { reason: "price cut" }), eff("company.operating.marketingQ", "set", 777_777, { reason: "budget 777,777" })],
      ctx,
      { source: "player", type: "move", visibility: "public", description: "Price cut backed by a 777,777 marketing budget" },
    );
    const ev = visibleStateFor("competitor", "comp-a", r.state).events.find((e) => e.id === r.event!.id)!;
    expect(ev.effects.map((e) => e.path)).toEqual(["company.kpis.priceIndex"]);
    expect(ev.description).not.toContain("777");
    expect(ev.description).toMatch(/priceIndex/);
    expect(ev.description).toMatch(/not observable/);
  });

  it("expiry events of hidden temporary effects are private too", () => {
    const r = applyEffects(testWorldState(), [eff("company.operating.extraCostsQ", "add", 250_000, { durationRounds: 1, reason: "penalty 250k" })], ctx);
    const later = expireTemporaryEffects(atRound(r.state, 1));
    expect(later.eventLog.at(-1)?.visibility).toBe("private");
    expect(JSON.stringify(visibleStateFor("competitor", "comp-a", later))).not.toContain("250");
  });
});

describe("3. invalid pipeline entries can't create money or capacity", () => {
  it("rejects negative capex per store (reviewer PoC) and stores < 1", () => {
    const s = testWorldState();
    const p = validateProposal(
      s,
      {
        effects: [],
        pipeline: [
          { id: "pX", city: "c", stores: 1, decidedRound: 0, opensRound: 10, capexPerStore: -1e9 },
          { id: "pY", city: "c", stores: -5, decidedRound: 0, opensRound: 10, capexPerStore: 1_500_000 },
          { id: "pZ", city: "c", stores: 0, decidedRound: 0, opensRound: 10, capexPerStore: 1_500_000 },
        ],
        spend: [{ id: "big", amount: 5e8, purpose: "free money" }],
      },
      ctx,
    );
    expect(p.ok).toBe(false);
    expect(p.adjusted.pipeline).toEqual([]);
    expect(p.adjusted.spend).toEqual([]);
    expect(p.funds.available).toBe(15_000_000);
    expect(p.violations.filter((v) => v.rule === "formulas").map((v) => v.ref)).toEqual(["pX", "pY", "pZ"]);
    expect(p.violations.some((v) => v.rule === "capital" && v.ref === "big")).toBe(true);
  });
});

describe("4. money/capacity bounds and who may add capacity", () => {
  it("operating money flows and capacity can't go negative", () => {
    const r = applyEffects(
      testWorldState(),
      ["marketingQ", "financingQ", "acquisitionsQ", "extraCostsQ", "logisticsCapacityStores"].map((k) => eff(`company.operating.${k}`, "add", -1e9)),
      ctx,
    );
    expect(r.rejected).toEqual([]);
    const o = r.state.company.operating;
    expect([o.marketingQ, o.financingQ, o.acquisitionsQ, o.extraCostsQ, o.logisticsCapacityStores]).toEqual([0, 0, 0, 0, 0]);
  });

  it("an outside actor writing logisticsCapacityStores doesn't make an expansion consistent", () => {
    const pipeline = [{ id: "p-new", city: "alpha-city", stores: 20, decidedRound: 0, opensRound: 1, capexPerStore: 100_000 }];
    const outsider = validateProposal(testWorldState(), { actorId: "landlords", effects: [eff("company.operating.logisticsCapacityStores", "add", 40)], pipeline }, ctx);
    expect(outsider.adjusted.pipeline?.[0].stores).toBe(12);
    expect(outsider.violations.some((v) => v.rule === "capacity")).toBe(true);
    const own = validateProposal(testWorldState(), { effects: [eff("company.operating.logisticsCapacityStores", "add", 40)], pipeline }, ctx);
    expect(own.adjusted.pipeline?.[0].stores).toBe(20);
    const ops = validateProposal(testWorldState(), { actorId: "cfo", effects: [eff("company.operating.logisticsCapacityStores", "add", 40)], pipeline }, ctx);
    expect(ops.adjusted.pipeline?.[0].stores).toBe(20);
  });
});

describe("5. expiry reverts stay within the hard bounds", () => {
  it("reverting a temporary awareness gain after a later drop does not go below 0", () => {
    let s = applyEffects(testWorldState(), [eff("company.kpis.awareness", "add", 0.5, { durationRounds: 1 })], ctx).state; // 0.55
    s = applyEffects(s, [eff("company.kpis.awareness", "set", 0.1)], ctx).state;
    const later = expireTemporaryEffects(atRound(s, 1)); // 0.1 − 0.5 → bounded
    expect(later.company.kpis.awareness).toBe(0);
    const r = applyEffects(testWorldState(), [eff("company.operating.marketingQ", "add", 100, { durationRounds: 1 })], ctx);
    const z = applyEffects(r.state, [eff("company.operating.marketingQ", "set", 0)], ctx).state;
    expect(expireTemporaryEffects(atRound(z, 1)).company.operating.marketingQ).toBe(0);
  });
});

describe("6. state-model integration (applyMove opts)", () => {
  it("moveId: default type move, id recorded, deterministic event id, private when internals are touched", () => {
    const s = testWorldState();
    const r = applyEffects(s, [eff("company.operating.marketingQ", "set", 300_000), eff("company.strategy.channels", "push", "ecommerce")], ctx, {
      source: "player",
      round: 0,
      eventId: "ev-r0-move-m1",
      moveId: "m1",
    });
    expect(r.rejected).toEqual([]);
    expect(r.event).toMatchObject({ id: "ev-r0-move-m1", type: "move", moveId: "m1", source: "player", visibility: "private" });
    expect(r.state.company.strategy.channels).toEqual(["stores", "ecommerce"]);
    expect(WorldStateSchema.safeParse(r.state).success).toBe(true);
    const pub = applyEffects(s, [eff("company.strategy.positioning", "set", "price_fighter")], ctx, { source: "player", moveId: "m2" });
    expect(pub.event).toMatchObject({ id: "ev-r0-move-m2", type: "move", moveId: "m2" });
    expect(pub.event?.visibility).toBeUndefined();
  });

  it("company strategy is owner-only and channel values are checked", () => {
    const s = testWorldState();
    const ext = applyEffects(s, [eff("company.strategy.channels", "remove", "stores"), eff("company.strategy.entryMode", "set", "acquire")], ctx, { actorId: "comp-a" });
    expect(ext.applied).toEqual([]);
    expect(ext.rejected[0].reason).toMatch(/player decision/);
    expect(applyEffects(s, [eff("company.strategy.channels", "push", "teleport")], ctx, { source: "player" }).rejected).toHaveLength(1);
    // Ruling F (round 2): only the player's move, not internal LLM departments.
    expect(applyEffects(s, [eff("company.strategy.entryMode", "set", "acquire")], ctx, { actorId: "cfo" }).applied).toHaveLength(0);
    expect(applyEffects(s, [eff("company.strategy.entryMode", "set", "acquire")], ctx, { source: "player" }).applied).toHaveLength(1);
    const v = validateProposal(s, { actorId: "comp-a", effects: [eff("company.strategy.positioning", "set", "premium")] }, ctx);
    expect(v.adjusted.effects).toEqual([]);
    expect(v.violations[0]).toMatchObject({ rule: "whitelist", severity: "rejected" });
  });
});

describe("7. strategic question is company-internal", () => {
  it("hidden from external stakeholders, visible to internal and white", () => {
    const s = testWorldState();
    expect(visibleStateFor("competitor", "comp-a", s).meta.strategicQuestion).toBeUndefined();
    expect(visibleStateFor("partner", "landlords", s).meta.strategicQuestion).toBeUndefined();
    expect(visibleStateFor("regulator", "authority", s).meta.strategicQuestion).toBeUndefined();
    expect(visibleStateFor("internal", "cfo", s).meta.strategicQuestion).toBe(s.meta.strategicQuestion);
    expect(visibleStateFor("white", "director", s).meta.strategicQuestion).toBe(s.meta.strategicQuestion);
  });
});

describe("8. the company's market share is derived", () => {
  it("market.shares.<companyId> is not writable; competitors' shares are", () => {
    const r = applyEffects(testWorldState(), [eff("market.shares.acme-retail", "set", 30), eff("market.shares.$company", "add", 5), eff("market.shares.comp-a", "add", -2)], ctx);
    expect(r.applied.map((e) => e.path)).toEqual(["market.shares.comp-a"]);
    expect(r.rejected.every((x) => /derived/.test(x.reason))).toBe(true);
    expect(isAllowedPath("market.shares.acme-retail", undefined, { companyId: "acme-retail" })).toBe(false);
  });
});

describe("9. results share no references with the new state", () => {
  it("mutating applied / event does not change the state's log", () => {
    const r = applyEffects(testWorldState(), [eff("market.growthPctYoY", "add", 1)], ctx);
    r.applied[0].value = 999;
    r.event!.effects[0].value = 999;
    r.event!.title = "tampered";
    expect(r.state.eventLog[0].effects[0].value).toBe(1);
    expect(r.state.eventLog[0].title).not.toBe("tampered");
  });
});

describe("10. conditionPaths resolves $company", () => {
  it("substitutes both tokens", () => {
    expect(conditionPaths({ all: [{ path: "market.shares.$company", op: ">", value: 5 }, { path: "actors.$self.posture", changedTo: "aggressive" }] }, { self: "comp-a", companyId: "acme-retail" })).toEqual([
      "market.shares.acme-retail",
      "actors.comp-a.posture",
    ]);
  });
});
