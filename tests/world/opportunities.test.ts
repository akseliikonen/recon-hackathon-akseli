import { describe, expect, it } from "vitest";
import { WorldStateSchema } from "../../src/engine/schemas";
import type { GameContext, TriggerRule, WorldState } from "../../src/engine/types";
import { detectOpportunities, expireOpportunities, updateOpportunities } from "../../src/engine/opportunities/engine";
import { applyAndPropagate } from "../../src/engine/opportunities/propagate";
import { applyEffects } from "../../src/engine/world/effects";
import { testContext, testWorldState } from "../fixtures";

const ctx = testContext();

function withRound(s: WorldState, round: number): WorldState {
  return { ...structuredClone(s), meta: { ...s.meta, round } };
}

/** prev → next where `effects` happened in round `round`. */
function step(prev: WorldState, round: number, effects: Parameters<typeof applyEffects>[1], c: GameContext = ctx): WorldState {
  return applyEffects(withRound(prev, round), effects, c, { source: "competitor", actorId: "comp-a", type: "reaction" }).state;
}

describe("detectOpportunities: pack trigger rules", () => {
  it("price war: market price level falls more than 5% in one round", () => {
    const prev = testWorldState();
    const next = step(prev, 1, [{ path: "market.priceLevelIndex", op: "mul", value: 0.93, reason: "undercut" }]);
    const opps = detectOpportunities(prev, next, ctx);
    expect(opps).toHaveLength(1);
    expect(opps[0]).toMatchObject({
      kind: "threat",
      title: "Price war forming",
      ruleId: "price-war",
      source: "rule",
      urgency: 1,
      createdRound: 1,
      expiresRound: 3,
      suggestedLevers: ["price", "marketing"],
    });
    expect(opps[0].triggeredBy).toEqual([next.eventLog.at(-1)!.id]);
    // A 3% drop is not a price war.
    const mild = step(prev, 1, [{ path: "market.priceLevelIndex", op: "mul", value: 0.97, reason: "promo" }]);
    expect(detectOpportunities(prev, mild, ctx)).toEqual([]);
    // Delta rules need a previous state.
    expect(detectOpportunities(undefined, next, ctx)).toEqual([]);
  });

  it("cash gate: negative cash forces a financing decision", () => {
    const prev = testWorldState();
    const next = withRound(prev, 2);
    next.company.kpis.cash = -1_000_000;
    const [opp] = detectOpportunities(prev, next, ctx);
    expect(opp).toMatchObject({ ruleId: "cash-gate", forcesDecision: true, kind: "threat", title: "Financing gate: cut capex or raise capital" });
    expect(opp.expiresRound).toBeUndefined();
  });

  it("wildcard rules fire once per matching actor and fill placeholders", () => {
    const prev = testWorldState();
    const next = step(prev, 1, [
      { path: "actors.comp-a.posture", op: "set", value: "aggressive", reason: "x" },
      { path: "actors.comp-b.posture", op: "set", value: "aggressive", reason: "y" },
    ]);
    const opps = detectOpportunities(prev, next, ctx);
    expect(opps.map((o) => o.title).sort()).toEqual(["Alpha Mart turns aggressive", "Budget Box turns aggressive"]);
    expect(new Set(opps.map((o) => o.id)).size).toBe(2);
  });

  it("dedupes against open opportunities", () => {
    const prev = testWorldState();
    const next = withRound(prev, 2);
    next.company.kpis.cash = -1;
    const first = updateOpportunities(prev, next, ctx).state;
    expect(first.opportunities).toHaveLength(1);
    const later = withRound(first, 3);
    expect(detectOpportunities(first, later, ctx)).toEqual([]);
  });

  it("respects cooldownRounds (peak season, cooldown 3, expires after 1 round)", () => {
    let s = testWorldState();
    s.company.kpis.storesOpen = 2;
    const atRound = (r: number) => {
      const n = withRound(s, r);
      n.environment.season = "peak";
      return n;
    };
    const r3 = updateOpportunities(s, atRound(3), ctx);
    expect(r3.created.map((o) => o.ruleId)).toEqual(["peak-season"]);
    expect(r3.created[0]).toMatchObject({ kind: "opportunity", expiresRound: 4 });
    s = r3.state;
    const r4 = updateOpportunities(s, atRound(4), ctx);
    expect(r4.expired.map((o) => o.ruleId)).toEqual(["peak-season"]);
    expect(r4.created).toEqual([]); // cooldown
    s = r4.state;
    const r7 = updateOpportunities(s, atRound(7), ctx);
    expect(r7.created.map((o) => o.ruleId)).toEqual(["peak-season"]);
  });

  it("respects once", () => {
    const c = testContext();
    const rule: TriggerRule = {
      id: "flag-once",
      when: { path: "environment.regulatory.flags", op: "contains", value: "local_content_rule_proposed" },
      create: { kind: "threat", title: "Local-content rule proposed", description: "Rule {value}", suggestedLevers: ["assortment"], urgency: 2, expiresInRounds: 1 },
      once: true,
    };
    c.industry.triggerRules = [rule];
    let s = testWorldState();
    s.environment.regulatory.flags = ["local_content_rule_proposed"];
    const a = updateOpportunities(s, withRound(s, 1), c);
    expect(a.created).toHaveLength(1);
    const b = updateOpportunities(a.state, withRound(a.state, 5), c);
    expect(b.created).toEqual([]);
  });

  it("selecting an opportunity has a prefilled move", () => {
    const c = testContext();
    c.industry.triggerRules = [
      {
        id: "vacant-sites",
        when: { path: "actors.*.kpis.stores", changedBy: -1 },
        create: {
          kind: "opportunity",
          title: "Acquire vacant prime sites from {actorName}",
          description: "{actorName} now has {value} stores",
          suggestedLevers: ["partnership", "location"],
          urgency: 2,
          expiresInRounds: 2,
          prefill: {
            title: "Take over {actorName} sites",
            posture: "attack",
            actions: [{ lever: "partnership", action: "acquire_sites", params: { from: "{key}" }, timing: "now" }],
          },
        },
      },
    ];
    const prev = testWorldState();
    const next = step(prev, 1, [{ path: "actors.comp-b.kpis.stores", op: "add", value: -4, reason: "closures" }], c);
    const [opp] = detectOpportunities(prev, next, c);
    expect(opp.title).toBe("Acquire vacant prime sites from Budget Box");
    expect(opp.description).toBe("Budget Box now has 46 stores");
    expect(opp.prefillMove).toMatchObject({ title: "Take over Budget Box sites", posture: "attack", source: "opportunity", opportunityId: opp.id });
    expect(opp.prefillMove?.actions[0].params).toEqual({ from: "comp-b" });
  });
});

describe("updateOpportunities / expireOpportunities", () => {
  it("adds opportunities + opportunity events, never mutating inputs", () => {
    const prev = testWorldState();
    const next = step(prev, 1, [{ path: "market.priceLevelIndex", op: "mul", value: 0.9, reason: "undercut" }]);
    const snap = structuredClone(next);
    const r = updateOpportunities(prev, next, ctx);
    expect(next).toEqual(snap);
    expect(r.state.opportunities.map((o) => o.ruleId)).toEqual(["price-war"]);
    const ev = r.state.eventLog.at(-1)!;
    expect(ev).toMatchObject({ type: "opportunity", title: "Price war forming", round: 1 });
    expect(WorldStateSchema.safeParse(r.state).success).toBe(true);
  });

  it("expires opportunities at expiresRound and resolves level-triggered threats once the condition clears", () => {
    const prev = testWorldState();
    const next = step(prev, 1, [{ path: "market.priceLevelIndex", op: "mul", value: 0.9, reason: "undercut" }]);
    next.company.kpis.cash = -5;
    const s1 = updateOpportunities(prev, next, ctx).state;
    expect(s1.opportunities.map((o) => o.ruleId).sort()).toEqual(["cash-gate", "price-war"]);

    const s2 = withRound(s1, 2);
    expect(expireOpportunities(s2, ctx).state.opportunities).toHaveLength(2);
    const s3 = withRound(s1, 3);
    const e3 = expireOpportunities(s3, ctx);
    expect(e3.expired.map((o) => o.ruleId)).toEqual(["price-war"]);
    expect(e3.state.opportunities.map((o) => o.ruleId)).toEqual(["cash-gate"]);

    const healed = withRound(s1, 2);
    healed.company.kpis.cash = 1_000_000;
    const r = updateOpportunities(s1, healed, ctx);
    expect(r.resolved.map((o) => o.ruleId)).toEqual(["cash-gate"]);
    expect(r.state.opportunities.map((o) => o.ruleId)).toEqual(["price-war"]);
  });

  it("applyAndPropagate: apply → injected recompute → trigger rules", () => {
    const recompute = (s: WorldState) => ({ ...s, company: { ...s.company, kpis: { ...s.company.kpis, cash: s.company.kpis.cash - 20_000_000 } } });
    const r = applyAndPropagate(testWorldState(), [{ path: "company.operating.extraCostsQ", op: "add", value: 20_000_000, reason: "penalty" }], ctx, {
      recompute,
      source: "regulator_public",
    });
    expect(r.applied).toHaveLength(1);
    expect(r.state.company.kpis.cash).toBe(-5_000_000);
    expect(r.opportunities.created.map((o) => o.ruleId)).toEqual(["cash-gate"]);
    expect(r.state.opportunities).toHaveLength(1);
  });

  it("analyst opportunities are never auto-resolved", () => {
    const s = testWorldState();
    s.opportunities = [
      { id: "a1", kind: "opportunity", title: "x", description: "y", triggeredBy: [], suggestedLevers: [], urgency: 3, createdRound: 0, source: "analyst" },
    ];
    expect(expireOpportunities(withRound(s, 9), ctx).state.opportunities).toHaveLength(1);
  });
});
