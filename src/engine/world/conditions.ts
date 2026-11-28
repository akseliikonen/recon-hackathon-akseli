// Safe condition evaluator (no eval). (PROMPT §8; semantics documented on ConditionExpr in schemas/conditions.ts)
import type { Comparator, ConditionExpr, ConditionValue, WorldState } from "../types";
import { expandPattern, getAtPath, resolvePathTokens, type PathVars } from "./paths";

export interface ConditionOptions {
  /** Replaces "$self" (actor triggers). */
  self?: string;
  /** Replaces "$company" (matchCondition/evaluateCondition default to state.meta.companyId). */
  companyId?: string;
}

/** One leaf match: the concrete path, the key matched by the first "*", and the values. */
export interface ConditionBinding {
  path: string;
  key?: string;
  value: unknown;
  previous?: unknown;
}

export interface ConditionMatch {
  ok: boolean;
  /** Matches of the satisfied leaves (for template placeholders and triggeredBy). */
  bindings: ConditionBinding[];
}

function compare(cur: unknown, op: Comparator, value: ConditionValue): boolean {
  if (op === "contains") {
    if (Array.isArray(cur)) return cur.includes(value);
    if (typeof cur === "string") return cur.includes(String(value));
    return false;
  }
  if (op === "==") return cur === value;
  if (op === "!=") return cur !== undefined && cur !== value;
  if (typeof cur !== "number" || typeof value !== "number" || !Number.isFinite(cur)) return false;
  switch (op) {
    case "<":
      return cur < value;
    case "<=":
      return cur <= value;
    case ">":
      return cur > value;
    case ">=":
      return cur >= value;
  }
}

function numericDelta(cur: unknown, prev: unknown): number | undefined {
  return typeof cur === "number" && typeof prev === "number" ? cur - prev : undefined;
}

function leaf(expr: ConditionExpr & { path: string }, state: WorldState, prev: WorldState | undefined, vars: PathVars): ConditionMatch {
  const path = resolvePathTokens(expr.path, vars);
  if (path.includes("$")) return { ok: false, bindings: [] };
  const candidates = expandPattern(state, path);
  const bindings: ConditionBinding[] = [];
  for (const c of candidates) {
    const previous = prev ? getAtPath(prev, c.path) : undefined;
    let ok = false;
    if ("op" in expr) {
      const measure = expr.measure ?? "value";
      if (measure === "value") {
        ok = compare(c.value, expr.op, expr.value);
      } else if (prev) {
        const d = numericDelta(c.value, previous);
        if (d !== undefined) {
          if (measure === "delta") ok = compare(d, expr.op, expr.value);
          else if (previous !== 0) ok = compare((d / Math.abs(previous as number)) * 100, expr.op, expr.value);
        }
      }
    } else if ("changedBy" in expr) {
      const d = prev ? numericDelta(c.value, previous) : undefined;
      if (d !== undefined) ok = expr.changedBy > 0 ? d >= expr.changedBy : expr.changedBy < 0 ? d <= expr.changedBy : d !== 0;
    } else if ("changedTo" in expr) {
      ok = prev !== undefined && c.value === expr.changedTo && previous !== expr.changedTo;
    }
    if (ok) bindings.push({ path: c.path, ...(c.key !== undefined ? { key: c.key } : {}), value: c.value, previous });
  }
  return { ok: bindings.length > 0, bindings };
}

/** Evaluates with bindings (which wildcard keys / paths satisfied the condition). */
export function matchCondition(
  expr: ConditionExpr,
  state: WorldState,
  prevState?: WorldState,
  opts: ConditionOptions = {},
): ConditionMatch {
  const vars: PathVars = { self: opts.self, companyId: opts.companyId ?? state.meta.companyId };
  const rec = (e: ConditionExpr): ConditionMatch => {
    if ("all" in e) {
      const parts = e.all.map(rec);
      const ok = parts.every((p) => p.ok);
      return { ok, bindings: ok ? parts.flatMap((p) => p.bindings) : [] };
    }
    if ("any" in e) {
      const parts = e.any.map(rec).filter((p) => p.ok);
      return { ok: parts.length > 0, bindings: parts.flatMap((p) => p.bindings) };
    }
    if ("not" in e) return { ok: !rec(e.not).ok, bindings: [] };
    return leaf(e, state, prevState, vars);
  };
  return rec(expr);
}

/** Interface contract: true if `expr` holds in `state` (delta/changed measures use `prevState`). */
export function evaluateCondition(expr: ConditionExpr, state: WorldState, prevState?: WorldState, opts: ConditionOptions = {}): boolean {
  return matchCondition(expr, state, prevState, opts).ok;
}

/** A "level" condition depends only on the current state (no delta/changedBy/changedTo). */
export function isLevelCondition(expr: ConditionExpr): boolean {
  if ("all" in expr) return expr.all.every(isLevelCondition);
  if ("any" in expr) return expr.any.every(isLevelCondition);
  if ("not" in expr) return isLevelCondition(expr.not);
  if ("changedBy" in expr || "changedTo" in expr) return false;
  return (expr.measure ?? "value") === "value";
}

/** All leaf paths of a condition (tokens resolved), e.g. for triggeredBy event matching. */
export function conditionPaths(expr: ConditionExpr, opts: ConditionOptions = {}): string[] {
  if ("all" in expr) return expr.all.flatMap((e) => conditionPaths(e, opts));
  if ("any" in expr) return expr.any.flatMap((e) => conditionPaths(e, opts));
  if ("not" in expr) return conditionPaths(expr.not, opts);
  return [resolvePathTokens(expr.path, { self: opts.self, companyId: opts.companyId })];
}
