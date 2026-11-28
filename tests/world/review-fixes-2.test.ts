// Regression tests for the Task 4 re-review findings A–I (probes t4r/p1–p4).
import { describe, expect, it } from "vitest";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { Effect, WorldState } from "../../src/engine/types";
import { validateProposal } from "../../src/engine/world/consistency";
import { applyEffects, expireTemporaryEffects, writerAuthority } from "../../src/engine/world/effects";
import { buildInitialState } from "../../src/engine/world/initialState";
import { isPathVisible, visibleStateFor, type ViewerType } from "../../src/engine/world/visibility";
import { addChild, createRoot } from "../../src/engine/world/tree";
import { actorBase, testContext, testWorldState } from "../fixtures";

const ctx = testContext();
const eff = (path: string, op: Effect["op"], value: number | string, extra: Partial<Effect> = {}): Effect => ({ path, op, value, reason: "x", ...extra });
const at = (s: WorldState, round: number): WorldState => ({ ...s, meta: { ...s.meta, round } });
const viewers: [ViewerType, string][] = [
  ["competitor", "comp-b"],
  ["customer", "seg-value"],
  ["partner", "landlords"],
  ["internal", "cfo"],
];
const seenBy = (s: WorldState) => viewers.map(([t, id]) => JSON.stringify(visibleStateFor(t, id, s)));

describe("A. expiry events don't leak skipped hidden reverts", () => {
  it("a hidden memo revert skipped because the memo changed since leaks to nobody (probe V5)", () => {
    let st = applyEffects(
      testWorldState(),
      [eff("actors.comp-a.memo", "set", "plan A", { reason: "comp-a SECRET: undercut acme in Q3", durationRounds: 1 }), eff("market.growthPctYoY", "add", 1, { reason: "boom", durationRounds: 1 })],
      ctx,
      { source: "comp-a", actorId: "comp-a" },
    ).state;
    st = applyEffects(st, [eff("actors.comp-a.memo", "set", "plan B", { reason: "update" })], ctx, { source: "comp-a", actorId: "comp-a" }).state;
    const ex = expireTemporaryEffects(at(st, 1));
    const last = ex.eventLog.at(-1)!;
    expect(last.visibility).toBe("private");
    expect(last.description).not.toContain("SECRET");
    expect(ex.environment.media).toEqual(st.environment.media);
    expect(ex.market.growthPctYoY).toBe(2);
    for (const json of seenBy(ex)) expect(json).not.toContain("SECRET");
  });

  it("hidden company temporary effects stay private on expiry (probe V6)", () => {
    const st = applyEffects(testWorldState(), [eff("company.operating.marketingQ", "add", 5e5, { reason: "secret burst 500k", durationRounds: 1 })], ctx, { source: "player" }).state;
    const ex = expireTemporaryEffects(at(st, 1));
    expect(ex.eventLog.at(-1)?.visibility).toBe("private");
    for (const json of seenBy(ex).slice(0, 3)) expect(json).not.toContain("secret burst");
  });
});

describe("B. titles and evidence notes are redacted when effects are stripped", () => {
  it("an agent-written title never reaches viewers who can't see the effect (probe V4)", () => {
    const r = applyEffects(
      testWorldState(),
      [eff("actors.comp-a.resources.warChest", "set", 5e7, { reason: "comp-a secret 50M war chest" }), eff("company.operating.extraCostsQ", "add", 1000, { reason: "lawsuit" })],
      ctx,
      { source: "comp-a", actorId: "comp-a", title: "comp-a deploys 50M war chest" },
    );
    const cfo = visibleStateFor("internal", "cfo", r.state).events.find((e) => e.id === r.event!.id)!;
    expect(cfo.effects.map((e) => e.path)).toEqual(["company.operating.extraCostsQ"]);
    expect(cfo.title).toBe("Alpha Mart took an action (partly non-public)");
    expect(JSON.stringify(cfo)).not.toMatch(/war chest|50M|5e7|50000000/);
    for (const json of seenBy(r.state)) expect(json).not.toMatch(/war chest/);
    // The actor itself still sees its own event in full.
    expect(visibleStateFor("competitor", "comp-a", r.state).events.find((e) => e.id === r.event!.id)?.title).toBe("comp-a deploys 50M war chest");
  });

  it("explicitly public events: caller title and evidence notes are dropped for outsiders (probe V3)", () => {
    const r = applyEffects(
      testWorldState(),
      [eff("company.kpis.priceIndex", "mul", 0.95, { reason: "price cut" }), eff("company.operating.marketingQ", "set", 777_777, { reason: "secret 777777" })],
      ctx,
      {
        source: "player",
        visibility: "public",
        title: "Budget 777,777",
        description: "marketing 777,777",
        evidence: [{ kind: "assumption", ref: "memo-1", confidence: "assumption", note: "internal memo: 777,777" }],
      },
    );
    const ev = visibleStateFor("competitor", "comp-b", r.state).events.find((e) => e.id === r.event!.id)!;
    expect(ev.title).toBe("The company took an action (partly non-public)");
    expect(ev.evidence).toEqual([{ kind: "assumption", ref: "memo-1", confidence: "assumption" }]);
    expect(JSON.stringify(ev)).not.toContain("777");
  });

  it("events with nothing stripped keep their title", () => {
    const r = applyEffects(testWorldState(), [eff("actors.comp-a.kpis.priceIndex", "mul", 0.95)], ctx, { source: "competitor", actorId: "comp-a", title: "Alpha matches prices" });
    expect(visibleStateFor("competitor", "comp-b", r.state).events.find((e) => e.id === r.event!.id)?.title).toBe("Alpha matches prices");
  });
});

describe("C. capacity is company-owned (two-step bypass, probe p4)", () => {
  it("an outside actor can't add logistics capacity, so a later 62-store pipeline is still trimmed", () => {
    const s = testWorldState();
    for (const f of ["logisticsCapacityStores", "financingQ", "marketingQ", "acquisitionsQ"]) {
      const p1 = validateProposal(s, { actorId: "comp-a", effects: [eff(`company.operating.${f}`, "add", 1000)] }, ctx);
      expect(p1.adjusted.effects).toEqual([]);
      expect(applyEffects(s, [eff(`company.operating.${f}`, "add", 1000)], ctx, { actorId: "comp-a", source: "comp-a" }).applied).toEqual([]);
    }
    const s2 = applyEffects(s, [eff("company.operating.logisticsCapacityStores", "add", 1000)], ctx, { actorId: "comp-a", source: "comp-a" }).state;
    const p2 = validateProposal(s2, { effects: [], pipeline: [{ id: "pX", city: "alpha-city", stores: 62, decidedRound: 0, opensRound: 10, capexPerStore: 1 }] }, ctx);
    expect(p2.adjusted.pipeline?.[0].stores).toBe(12);
    // Surprises / external costs can still hit extraCostsQ.
    expect(applyEffects(s, [eff("company.operating.extraCostsQ", "add", 1000)], ctx, { actorId: "landlords" }).applied).toHaveLength(1);
  });
});

describe("D. writer authority uses actorId, actorType and source", () => {
  it("classifies writers", () => {
    const s = testWorldState();
    expect(writerAuthority(s, {})).toBe("player");
    expect(writerAuthority(s, { source: "player" })).toBe("player");
    expect(writerAuthority(s, { source: "model", moveId: "m1" })).toBe("player");
    expect(writerAuthority(s, { source: "model" })).toBe("company");
    expect(writerAuthority(s, { source: "cfo" })).toBe("company");
    expect(writerAuthority(s, { actorId: "cfo" })).toBe("company");
    expect(writerAuthority(s, { source: "comp-a" })).toBe("external");
    expect(writerAuthority(s, { source: "competitor" })).toBe("external");
    expect(writerAuthority(s, { source: "surprise" })).toBe("external");
    expect(writerAuthority(s, { actorType: "competitor" })).toBe("external");
    expect(writerAuthority(s, { actorId: "ghost" })).toBe("external");
    expect(writerAuthority(s, { actorId: "cfo", actorType: "competitor" })).toBe("external");
  });

  it("source or actorType alone can't pass as the company in applyEffects / validateProposal", () => {
    const s = testWorldState();
    expect(applyEffects(s, [eff("company.strategy.channels", "push", "b2b")], ctx, { source: "comp-a" }).applied).toEqual([]);
    const v = validateProposal(s, { actorType: "competitor", effects: [eff("company.strategy.channels", "push", "b2b")] }, ctx);
    expect(v.adjusted.effects).toEqual([]);
    const cap = validateProposal(
      s,
      { source: "comp-a", effects: [eff("company.operating.logisticsCapacityStores", "add", 100)], pipeline: [{ id: "p", city: "alpha-city", stores: 30, decidedRound: 0, opensRound: 5, capexPerStore: 1 }] },
      ctx,
    );
    expect(cap.adjusted.pipeline?.[0].stores).toBe(12);
    // actorType-only proposers are visibility-checked too.
    const vis = validateProposal(s, { actorType: "competitor", effects: [eff("actors.comp-a.kpis.priceIndex", "mul", 0.95)], observedPaths: ["company.kpis.cash"] }, ctx);
    expect(vis.violations.map((x) => x.rule)).toContain("visibility");
  });
});

describe("E/F. company strategy: pack entry modes, player only", () => {
  it("entryMode must be a pack entry mode", () => {
    const s = testWorldState();
    expect(applyEffects(s, [eff("company.strategy.entryMode", "set", "nonexistent_mode")], ctx, { source: "player" }).rejected[0].reason).toMatch(/entry mode/);
    expect(applyEffects(s, [eff("company.strategy.entryMode", "set", "acquire")], ctx, { source: "player" }).state.company.strategy.entryMode).toBe("acquire");
    expect(applyEffects(s, [eff("company.strategy.positioning", "set", "x".repeat(500))], ctx, { source: "player" }).applied).toEqual([]);
  });

  it("internal departments can't change strategy; the player's move (and the model applying it) can", () => {
    const s = testWorldState();
    for (const o of [{ actorId: "cfo" }, { source: "cfo" }, { source: "model" }, { actorId: "landlords" }]) {
      expect(applyEffects(s, [eff("company.strategy.channels", "remove", "stores")], ctx, o).applied).toEqual([]);
    }
    expect(applyEffects(s, [eff("company.strategy.channels", "push", "ecommerce")], ctx, { source: "model", moveId: "m1" }).applied).toHaveLength(1);
    expect(validateProposal(s, { actorId: "cfo", effects: [eff("company.strategy.positioning", "set", "premium")] }, ctx).adjusted.effects).toEqual([]);
    expect(validateProposal(s, { effects: [eff("company.strategy.positioning", "set", "premium")] }, ctx).ok).toBe(true);
  });
});

describe("G. built-in property names are never created keys (probe p1)", () => {
  it("rejects toString / valueOf / hasOwnProperty / … in created-key positions", () => {
    const s = testWorldState();
    const paths = [
      "actors.comp-a.kpis.toString",
      "actors.comp-a.resources.hasOwnProperty",
      "actors.comp-a.kpis.valueOf",
      "market.shares.toString",
      "market.shares.valueOf",
      "company.operating.toString",
      "actors.toString.relationship",
      "actors.hasOwnProperty.relationship",
      "actors.comp-a.kpis.__defineGetter__",
      "actors.comp-a.kpis.isPrototypeOf",
    ];
    const r = applyEffects(s, paths.map((p) => eff(p, "set", 1)), ctx);
    expect(r.applied).toEqual([]);
    expect(r.rejected).toHaveLength(paths.length);
    expect(Object.hasOwn(r.state.actors["comp-a"].kpis, "toString")).toBe(false);
    expect(Object.hasOwn(r.state.market.shares, "valueOf")).toBe(false);
    expect(WorldStateSchema.safeParse(r.state).success).toBe(true);
  });
});

describe("H. isPathVisible agrees with visibleStateFor on the strategic question", () => {
  it("external classes can't see meta.strategicQuestion", () => {
    const s = testWorldState();
    expect(isPathVisible("public", "comp-a", "meta.strategicQuestion", s)).toBe(false);
    expect(isPathVisible("counterparty", "landlords", "meta.strategicQuestion", s)).toBe(false);
    expect(isPathVisible("regulator", "authority", "meta.strategicQuestion", s)).toBe(false);
    expect(isPathVisible("internal", "cfo", "meta.strategicQuestion", s)).toBe(true);
    expect(isPathVisible("full", "director", "meta.strategicQuestion", s)).toBe(true);
    expect(isPathVisible("public", "comp-a", "meta.round", s)).toBe(true);
  });
});

describe("I. own __proto__ keys can't re-prototype maps", () => {
  it("visibleStateFor builds a null-prototype actors map", () => {
    const s = structuredClone(testWorldState());
    Object.defineProperty(s.actors, "__proto__", { value: structuredClone(s.actors["comp-a"]), enumerable: true, writable: true, configurable: true });
    const v = visibleStateFor("competitor", "comp-b", s);
    expect(Object.getPrototypeOf(v.actors)).toBeNull();
    expect(Object.hasOwn(v.actors, "__proto__")).toBe(true);
    expect(Object.keys(v.actors)).toContain("comp-a");
    // Writes through such a key are still rejected and never pollute.
    const r = applyEffects(s, [eff("actors.__proto__.relationship", "add", 0.5)], ctx);
    expect(r.applied).toEqual([]);
    expect(({} as Record<string, unknown>).relationship).toBeUndefined();
  });

  it("packs and trees can't introduce forbidden ids", () => {
    const c = testContext();
    c.country.stakeholders.push({ ...actorBase("__proto__", "Evil", "public", "green", "public", []) }, { ...actorBase("toString", "Evil 2", "public", "green", "public", []) });
    const s = buildInitialState(c, 1);
    expect(Object.hasOwn(s.actors, "__proto__")).toBe(false);
    expect(Object.hasOwn(s.actors, "toString")).toBe(false);
    expect(Object.getPrototypeOf(s.actors)).toBe(Object.prototype);
    expect(() => addChild(createRoot(s), "n0", { state: s, id: "__proto__" })).toThrow();
  });
});
