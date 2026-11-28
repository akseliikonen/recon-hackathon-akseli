import { describe, expect, it } from "vitest";
import type { ConditionExpr } from "../../src/engine/types";
import { evaluateCondition, isLevelCondition, matchCondition } from "../../src/engine/world/conditions";
import { testWorldState } from "../fixtures";

const prev = testWorldState();
const next = (() => {
  const s = testWorldState();
  s.market.priceLevelIndex = 0.93;
  s.company.kpis.cash = -2_000_000;
  s.actors["comp-b"].posture = "aggressive";
  s.environment.regulatory.flags = ["local_content_rule_proposed"];
  s.environment.season = "peak";
  return s;
})();

describe("evaluateCondition: compare", () => {
  it("compares numbers with every comparator", () => {
    const c = (op: "<" | "<=" | ">" | ">=" | "==" | "!=", value: number) =>
      evaluateCondition({ path: "company.kpis.cash", op, value }, prev);
    expect(c("==", 15_000_000)).toBe(true);
    expect(c("!=", 15_000_000)).toBe(false);
    expect(c("<", 16_000_000)).toBe(true);
    expect(c("<=", 15_000_000)).toBe(true);
    expect(c(">", 15_000_000)).toBe(false);
    expect(c(">=", 15_000_000)).toBe(true);
  });

  it("compares strings and supports contains on lists and strings", () => {
    expect(evaluateCondition({ path: "environment.season", op: "==", value: "peak" }, next)).toBe(true);
    expect(evaluateCondition({ path: "environment.season", op: "!=", value: "peak" }, next)).toBe(false);
    expect(evaluateCondition({ path: "environment.regulatory.flags", op: "contains", value: "local_content_rule_proposed" }, next)).toBe(true);
    expect(evaluateCondition({ path: "environment.regulatory.flags", op: "contains", value: "x" }, next)).toBe(false);
    expect(evaluateCondition({ path: "meta.quarterLabel", op: "contains", value: "2027" }, next)).toBe(true);
  });

  it("missing paths and type mismatches are false, never throw", () => {
    expect(evaluateCondition({ path: "company.kpis.nothing", op: "<", value: 1 }, prev)).toBe(false);
    expect(evaluateCondition({ path: "environment.season", op: "<", value: 1 }, prev)).toBe(false);
    expect(evaluateCondition({ path: "company.kpis.cash", op: "contains", value: 1 }, prev)).toBe(false);
  });

  it("wildcards are true if any match satisfies the leaf, and bind the key", () => {
    const expr: ConditionExpr = { path: "actors.*.posture", op: "==", value: "aggressive" };
    expect(evaluateCondition(expr, prev)).toBe(false);
    const m = matchCondition(expr, next);
    expect(m.ok).toBe(true);
    expect(m.bindings.map((b) => b.key)).toEqual(["comp-b"]);
  });

  it("$self is replaced by the evaluating actor", () => {
    const expr: ConditionExpr = { path: "actors.$self.kpis.stores", op: ">", value: 60 };
    expect(evaluateCondition(expr, prev, undefined, { self: "comp-a" })).toBe(true);
    expect(evaluateCondition(expr, prev, undefined, { self: "comp-b" })).toBe(false);
  });
});

describe("evaluateCondition: deltas over the previous state", () => {
  it("delta and deltaPct", () => {
    expect(evaluateCondition({ path: "market.priceLevelIndex", op: "<", value: -5, measure: "deltaPct" }, next, prev)).toBe(true);
    expect(evaluateCondition({ path: "market.priceLevelIndex", op: "<", value: -10, measure: "deltaPct" }, next, prev)).toBe(false);
    expect(evaluateCondition({ path: "company.kpis.cash", op: "<=", value: -17_000_000, measure: "delta" }, next, prev)).toBe(true);
  });

  it("delta measures are false without a previous state", () => {
    expect(evaluateCondition({ path: "market.priceLevelIndex", op: "<", value: -5, measure: "deltaPct" }, next)).toBe(false);
    expect(evaluateCondition({ path: "company.kpis.cash", changedBy: -1 }, next)).toBe(false);
  });

  it("changedBy (both directions) and changedTo", () => {
    expect(evaluateCondition({ path: "company.kpis.cash", changedBy: -10_000_000 }, next, prev)).toBe(true);
    expect(evaluateCondition({ path: "company.kpis.cash", changedBy: 1 }, next, prev)).toBe(false);
    expect(evaluateCondition({ path: "actors.*.posture", changedTo: "aggressive" }, next, prev)).toBe(true);
    // No change between identical states.
    expect(evaluateCondition({ path: "actors.*.posture", changedTo: "aggressive" }, next, next)).toBe(false);
  });
});

describe("evaluateCondition: combinators", () => {
  it("all / any / not", () => {
    const peak: ConditionExpr = { path: "environment.season", op: "==", value: "peak" };
    const rich: ConditionExpr = { path: "company.kpis.cash", op: ">", value: 0 };
    expect(evaluateCondition({ all: [peak, { not: rich }] }, next)).toBe(true);
    expect(evaluateCondition({ all: [peak, rich] }, next)).toBe(false);
    expect(evaluateCondition({ any: [peak, rich] }, next)).toBe(true);
    expect(evaluateCondition({ any: [] }, next)).toBe(false);
    expect(evaluateCondition({ all: [] }, next)).toBe(true);
  });

  it("classifies level vs change conditions", () => {
    expect(isLevelCondition({ path: "company.kpis.cash", op: "<", value: 0 })).toBe(true);
    expect(isLevelCondition({ all: [{ path: "a", op: "<", value: 0 }, { path: "b", changedBy: 1 }] })).toBe(false);
    expect(isLevelCondition({ path: "a", op: "<", value: 0, measure: "delta" })).toBe(false);
  });
});
