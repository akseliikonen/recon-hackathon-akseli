import { describe, expect, it } from "vitest";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { Effect, WorldState } from "../../src/engine/types";
import { applyEffects, expireTemporaryEffects } from "../../src/engine/world/effects";
import { checkPath, isAllowedPath, matchPattern, matchScope } from "../../src/engine/world/paths";
import { testContext, testWorldState } from "../fixtures";

const ctx = testContext();
const eff = (path: string, op: Effect["op"], value: number | string, extra: Partial<Effect> = {}): Effect => ({
  path,
  op,
  value,
  reason: "test",
  ...extra,
});
const atRound = (s: WorldState, round: number): WorldState => ({ ...s, meta: { ...s.meta, round } });

describe("paths: whitelist and scopes", () => {
  it("accepts whitelisted paths and patterns", () => {
    expect(isAllowedPath("company.kpis.priceIndex")).toBe(true);
    expect(isAllowedPath("actors.comp-a.posture")).toBe(true);
    expect(isAllowedPath("actors.comp-a.kpis.priceIndex")).toBe(true);
    expect(isAllowedPath("environment.regulatory.flags")).toBe(true);
    expect(isAllowedPath("company.operating.serviceLevel")).toBe(true);
    expect(isAllowedPath("company.operating.staffingGapPct")).toBe(true);
    expect(isAllowedPath("company.flags")).toBe(true);
  });

  it("rejects unknown and derived paths", () => {
    expect(isAllowedPath("company.secretPlan")).toBe(false);
    expect(isAllowedPath("meta.round")).toBe(false);
    expect(isAllowedPath("actors.comp-a.posture.extra")).toBe(false);
    const cash = checkPath("company.kpis.cash");
    expect(cash.ok).toBe(false);
    if (!cash.ok) expect(cash.reason).toMatch(/derived KPI/);
  });

  it("matches agent scopes with $self and a trailing wildcard", () => {
    const scope = ["actors.$self.*", "market.priceLevelIndex"];
    expect(isAllowedPath("actors.comp-a.kpis.priceIndex", scope, { self: "comp-a" })).toBe(true);
    expect(isAllowedPath("actors.comp-a.posture", scope, { self: "comp-a" })).toBe(true);
    expect(isAllowedPath("actors.comp-b.posture", scope, { self: "comp-a" })).toBe(false);
    expect(isAllowedPath("company.kpis.awareness", scope, { self: "comp-a" })).toBe(false);
    expect(isAllowedPath("market.priceLevelIndex", scope, { self: "comp-a" })).toBe(true);
  });

  it("glob semantics: * is one segment, ** is one or more", () => {
    expect(matchPattern("actors.*.posture", "actors.x.posture")).toBe(true);
    expect(matchPattern("actors.*.posture", "actors.x.y.posture")).toBe(false);
    expect(matchPattern("actors.**", "actors.x.kpis.stores")).toBe(true);
    expect(matchScope("company.operating.*", "company.operating.costMult")).toBe(true);
    expect(matchScope("company.kpis.awareness", "company.kpis.nps")).toBe(false);
  });
});

describe("applyEffects", () => {
  it("rejects non-whitelisted and out-of-scope effects and logs why", () => {
    const s0 = testWorldState();
    const r = applyEffects(
      s0,
      [
        eff("company.kpis.cash", "add", 1_000_000),
        eff("company.secretPlan", "set", "x"),
        eff("actors.comp-b.posture", "set", "aggressive"),
        eff("actors.$self.posture", "set", "aggressive"),
      ],
      ctx,
      { actorId: "comp-a", source: "competitor", scope: ["actors.$self.*"], type: "reaction" },
    );
    expect(r.applied.map((e) => e.path)).toEqual(["actors.comp-a.posture"]);
    expect(r.rejected).toHaveLength(3);
    expect(r.rejected[0].reason).toMatch(/derived/);
    expect(r.rejected[1].reason).toMatch(/not whitelisted/);
    expect(r.rejected[2].reason).toMatch(/outside the agent scope/);
    expect(r.state.actors["comp-a"].posture).toBe("aggressive");
    expect(r.state.actors["comp-b"].posture).toBe("watchful");
    expect(r.state.company.kpis.cash).toBe(s0.company.kpis.cash);
    const types = r.state.eventLog.map((e) => e.type);
    expect(types).toEqual(["reaction", "consistency"]);
    expect(r.state.eventLog[1].description).toMatch(/company\.kpis\.cash/);
  });

  it("rejects bad values and ops", () => {
    const r = applyEffects(
      testWorldState(),
      [
        eff("actors.comp-a.posture", "set", "furious"),
        eff("actors.ghost.posture", "set", "aggressive"),
        eff("company.kpis.priceIndex", "push", "x"),
        eff("company.kpis.priceIndex", "add", "lots"),
        eff("company.operating.notAField", "add", 1),
        eff("actors.comp-a.kpis.newKpi", "mul", 2),
      ],
      ctx,
    );
    expect(r.applied).toHaveLength(0);
    expect(r.rejected).toHaveLength(6);
  });

  it("clamps numeric changes with the industry pack rules (per effect) and hard bounds", () => {
    const r = applyEffects(
      testWorldState(),
      [
        eff("actors.comp-a.kpis.priceIndex", "mul", 0.7), // max ±15% per effect → 0.85
        eff("company.kpis.nps", "add", 40), // max ±15 abs → 35
        eff("company.kpis.awareness", "set", 1.4), // max 1
        eff("actors.comp-b.kpis.priceIndex", "mul", 0.9), // within limits
        eff("actors.comp-b.kpis.priceIndex", "mul", 0.9), // per effect, not cumulative → 0.92*0.81
      ],
      ctx,
    );
    expect(r.rejected).toHaveLength(0);
    expect(r.state.actors["comp-a"].kpis.priceIndex).toBeCloseTo(0.85, 10);
    expect(r.state.company.kpis.nps).toBe(35);
    expect(r.state.company.kpis.awareness).toBe(1);
    expect(r.state.actors["comp-b"].kpis.priceIndex).toBeCloseTo(0.92 * 0.81, 10);
    expect(r.adjusted).toHaveLength(3);
    // The applied effect is rewritten to what was effectively applied.
    expect(r.applied[0].value).toBeCloseTo(0.85, 10);
    expect(r.applied[1].value).toBe(15);
    expect(r.applied[0].reason).toMatch(/clamped/);
  });

  it("clamps a pack min bound", () => {
    let s = testWorldState();
    for (let i = 0; i < 10; i++) s = applyEffects(s, [eff("actors.comp-a.kpis.priceIndex", "mul", 0.85)], ctx).state;
    expect(s.actors["comp-a"].kpis.priceIndex).toBeCloseTo(0.5, 10);
  });

  it("never mutates its input and is deterministic", () => {
    const s0 = testWorldState();
    const snapshot = structuredClone(s0);
    const effects = [eff("market.priceLevelIndex", "mul", 0.95), eff("environment.regulatory.flags", "push", "x_flag")];
    const a = applyEffects(s0, effects, ctx, { source: "surprise", type: "surprise", wave: 1 });
    const b = applyEffects(s0, effects, ctx, { source: "surprise", type: "surprise", wave: 1 });
    expect(s0).toEqual(snapshot);
    expect(a.state).toEqual(b.state);
    expect(a.state.eventLog[0].id).toBe(b.state.eventLog[0].id);
    expect(a.state.eventLog[0].timestamp).toBe("2027-01-01T00:00:00.000Z");
    expect(WorldStateSchema.safeParse(a.state).success).toBe(true);
  });

  it("appends a WorldEvent carrying the applied effects", () => {
    const r = applyEffects(testWorldState(), [eff("environment.macro.interestRatePct", "add", 0.5)], ctx, {
      source: "surprise",
      type: "surprise",
      title: "Rate hike",
      round: 0,
      wave: 2,
    });
    expect(r.state.eventLog).toHaveLength(1);
    const ev = r.state.eventLog[0];
    expect(ev).toMatchObject({ type: "surprise", source: "surprise", title: "Rate hike", wave: 2, round: 0 });
    expect(ev.effects).toEqual(r.applied);
    expect(r.event?.id).toBe(ev.id);
    expect(r.state.environment.macro.interestRatePct).toBe(3);
  });

  it("uses an injected clock for timestamps when given", () => {
    const clock = { now: () => 5, iso: () => "T-5" };
    const r = applyEffects(testWorldState(), [eff("market.growthPctYoY", "add", 1)], ctx, { clock });
    expect(r.state.eventLog[0].timestamp).toBe("T-5");
  });

  it("calls the injected recompute hook after applying", () => {
    let called = 0;
    const r = applyEffects(testWorldState(), [eff("company.operating.marketingQ", "set", 100)], ctx, {
      recompute: (s) => {
        called++;
        return { ...s, company: { ...s.company, kpis: { ...s.company.kpis, opexQ: s.company.operating.marketingQ } } };
      },
    });
    expect(called).toBe(1);
    expect(r.state.company.kpis.opexQ).toBe(100);
  });

  it("creates optional fields from the schema fix (staffingGapPct, company.flags)", () => {
    const r = applyEffects(
      testWorldState(),
      [
        eff("company.operating.staffingGapPct", "add", 1.7),
        eff("company.flags", "push", "capex_freeze"),
        eff("actors.comp-a.kpis.loyaltyMembers", "set", 1000),
      ],
      ctx,
    );
    expect(r.rejected).toEqual([]);
    const s = r.state as unknown as { company: { operating: Record<string, number>; flags: string[] } };
    expect(s.company.operating.staffingGapPct).toBe(1);
    expect(s.company.flags).toEqual(["capex_freeze"]);
    expect(r.state.actors["comp-a"].kpis.loyaltyMembers).toBe(1000);
  });
});

describe("temporary effects", () => {
  it("records temporary effects with expiresRound and reverts them on expiry", () => {
    const s0 = testWorldState();
    const r = applyEffects(s0, [eff("company.operating.serviceLevel", "mul", 0.9, { durationRounds: 1 })], ctx, {
      source: "surprise",
      type: "surprise",
    });
    expect(r.state.company.operating.serviceLevel).toBeCloseTo(0.9, 10);
    expect(r.state.temporaryEffects).toHaveLength(1);
    expect(r.state.temporaryEffects[0]).toMatchObject({ appliedRound: 0, expiresRound: 1 });
    expect(r.state.temporaryEffects[0].sourceEventId).toBe(r.state.eventLog[0].id);

    // Still active in round 0.
    const same = expireTemporaryEffects(r.state);
    expect(same.company.operating.serviceLevel).toBeCloseTo(0.9, 10);
    expect(same.temporaryEffects).toHaveLength(1);

    const next = expireTemporaryEffects(atRound(r.state, 1));
    expect(next.company.operating.serviceLevel).toBeCloseTo(1, 10);
    expect(next.temporaryEffects).toHaveLength(0);
    expect(next.eventLog.at(-1)?.type).toBe("derived");
    expect(next.eventLog.at(-1)?.title).toMatch(/expired/i);
    // input untouched
    expect(r.state.temporaryEffects).toHaveLength(1);
  });

  it("reverts only the temporary delta, keeping later permanent changes", () => {
    let s = applyEffects(testWorldState(), [eff("company.operating.costMult", "add", 0.1, { durationRounds: 2 })], ctx).state;
    s = applyEffects(s, [eff("company.operating.costMult", "add", 0.05)], ctx).state;
    expect(expireTemporaryEffects(atRound(s, 1)).company.operating.costMult).toBeCloseTo(1.15, 10);
    expect(expireTemporaryEffects(atRound(s, 2)).company.operating.costMult).toBeCloseTo(1.05, 10);
  });

  it("temporary flags are removed on expiry, but a flag that already existed stays", () => {
    const base = testWorldState();
    base.environment.regulatory.flags = ["already"];
    const r = applyEffects(
      base,
      [
        eff("environment.regulatory.flags", "push", "compliance_review", { durationRounds: 2 }),
        eff("environment.regulatory.flags", "push", "already", { durationRounds: 2 }),
      ],
      ctx,
    );
    expect(r.state.environment.regulatory.flags).toEqual(["already", "compliance_review"]);
    const later = expireTemporaryEffects(atRound(r.state, 2));
    expect(later.environment.regulatory.flags).toEqual(["already"]);
  });

  it("temporary posture changes revert unless the posture changed again since", () => {
    const r = applyEffects(testWorldState(), [eff("actors.comp-a.posture", "set", "aggressive", { durationRounds: 1 })], ctx);
    expect(expireTemporaryEffects(atRound(r.state, 1)).actors["comp-a"].posture).toBe("watchful");
    const moved = applyEffects(r.state, [eff("actors.comp-a.posture", "set", "defensive")], ctx).state;
    expect(expireTemporaryEffects(atRound(moved, 1)).actors["comp-a"].posture).toBe("defensive");
  });
});
