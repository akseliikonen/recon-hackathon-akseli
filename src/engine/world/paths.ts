// Effect-path whitelist and pattern matching. (PROMPT §4.2; U3 scopes, U7)
//
// LLMs (and every other effect source) may only touch paths that match a rule in
// EFFECT_WHITELIST. Derived KPIs are never writable: the state model recomputes them.
//
// Pattern syntax (whitelist, clamp rules, agent scopes):
//   - segments are separated by "."
//   - "*" matches exactly one segment
//   - "**" matches one or more segments
//   - tokens "$self" (acting actor id) and "$company" (meta.companyId) are substituted
//     before matching
// Agent scopes are prefix patterns: a TRAILING "*" in a scope pattern matches the rest
// of the path (one or more segments), so "actors.$self.*" covers
// "actors.<self>.kpis.priceIndex". The whitelist still fixes the exact shape.
import type { EffectOp } from "../types";

/** What kind of value a whitelisted path holds; decides the allowed ops and value type. */
export type PathKind = "number" | "list" | "posture" | "string";

export interface PathRule {
  pattern: string;
  kind: PathKind;
  ops: readonly EffectOp[];
  /** May the leaf be created if missing (records such as actor kpis, market shares)? */
  createIfMissing?: boolean;
  /** Hard bounds from the schema (applied after pack clamps, and on expiry reverts). */
  bounds?: { min?: number; max?: number };
  /**
   * Who may write the path (see effects.ts `writerAuthority`):
   *   "player"  = only the leadership's own move (source "player", or the model applying a move)
   *   "company" = the player or the company's internal departments
   * Omitted = anyone (subject to agent scopes). External writers are rejected.
   */
  owner?: "player" | "company";
  /** Allowed string values (enum-like paths, e.g. channel ids). */
  values?: readonly string[];
  /** Allowed string values taken from the industry pack. */
  valuesFrom?: "entryModes";
  /** Max string length for free-text values. */
  maxLength?: number;
  note?: string;
}

const NUM_OPS: readonly EffectOp[] = ["add", "mul", "set"];
const LIST_OPS: readonly EffectOp[] = ["push", "remove"];
const SET_ONLY: readonly EffectOp[] = ["set"];
const NON_NEGATIVE = { min: 0 };
const CHANNELS = ["stores", "ecommerce", "click_collect", "b2b", "marketplace"] as const;

/**
 * Path segments / keys that could reach or shadow Object.prototype ("__proto__", "constructor",
 * "toString", "hasOwnProperty", ...): never valid in a world-state path or as a created key.
 */
export const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype", ...Object.getOwnPropertyNames(Object.prototype)]);

/** Company KPIs that are inputs/stocks (not derived), so effects may move them. */
export const WRITABLE_COMPANY_KPIS = ["priceIndex", "awareness", "nps"] as const;

/** Company KPIs recomputed by the state model; effects on them are rejected (U7 rule 6). */
export const DERIVED_COMPANY_KPIS = [
  "storesOpen",
  "storesPipeline",
  "revenueQ",
  "onlineRevenueQ",
  "b2bRevenueQ",
  "grossMarginPct",
  "opexQ",
  "ebitQ",
  "cash",
  "capexThisQ",
  "capexCommitted",
  "marketSharePct",
  "staff",
  "homeMarketStrain",
] as const;

/** Money flows in company.operating (U7 rules 1 and 6 look at these). */
export const MONEY_OPERATING_FIELDS = ["marketingQ", "financingQ", "acquisitionsQ", "extraCostsQ"] as const;

/** The complete effect whitelist. Order matters only for `matchRule` (first match wins). */
export const EFFECT_WHITELIST: readonly PathRule[] = [
  { pattern: "company.kpis.priceIndex", kind: "number", ops: NUM_OPS, bounds: { min: 0.01 } },
  { pattern: "company.kpis.awareness", kind: "number", ops: NUM_OPS, bounds: { min: 0, max: 1 } },
  { pattern: "company.kpis.nps", kind: "number", ops: NUM_OPS, bounds: { min: -100, max: 100 } },
  { pattern: "company.homeKpis.rolloutPace", kind: "number", ops: NUM_OPS, bounds: { min: 0 } },
  // Optional field (schema fix on main): share of required staff the company could not hire.
  {
    pattern: "company.operating.staffingGapPct",
    kind: "number",
    ops: NUM_OPS,
    createIfMissing: true,
    bounds: { min: 0, max: 1 },
  },
  // Money flows and capacity can't go negative (U7 cash/financing rules live in consistency.ts).
  // Company spending decisions and own capacity: only the company (player / internal departments).
  { pattern: "company.operating.marketingQ", kind: "number", ops: NUM_OPS, bounds: NON_NEGATIVE, owner: "company" },
  { pattern: "company.operating.financingQ", kind: "number", ops: NUM_OPS, bounds: NON_NEGATIVE, owner: "company" },
  { pattern: "company.operating.acquisitionsQ", kind: "number", ops: NUM_OPS, bounds: NON_NEGATIVE, owner: "company" },
  { pattern: "company.operating.logisticsCapacityStores", kind: "number", ops: NUM_OPS, bounds: NON_NEGATIVE, owner: "company" },
  // Costs imposed by others (penalties, rent) stay writable by external actors.
  { pattern: "company.operating.extraCostsQ", kind: "number", ops: NUM_OPS, bounds: NON_NEGATIVE },
  { pattern: "company.operating.*", kind: "number", ops: NUM_OPS, note: "lever inputs and agent modifiers" },
  // Leadership decisions, written by the state model's levers when applying a player move only.
  { pattern: "company.strategy.channels", kind: "list", ops: LIST_OPS, owner: "player", values: CHANNELS },
  { pattern: "company.strategy.positioning", kind: "string", ops: SET_ONLY, owner: "player", maxLength: 120 },
  { pattern: "company.strategy.entryMode", kind: "string", ops: SET_ONLY, owner: "player", valuesFrom: "entryModes" },
  // Optional field (schema fix on main): company-level flags (finance/ops flags).
  { pattern: "company.flags", kind: "list", ops: LIST_OPS, createIfMissing: true },
  { pattern: "market.priceLevelIndex", kind: "number", ops: NUM_OPS, bounds: { min: 0.01 } },
  { pattern: "market.growthPctYoY", kind: "number", ops: NUM_OPS },
  { pattern: "market.sizeQ", kind: "number", ops: NUM_OPS, bounds: { min: 0 } },
  { pattern: "market.shares.*", kind: "number", ops: NUM_OPS, createIfMissing: true, bounds: { min: 0, max: 100 } },
  { pattern: "actors.*.posture", kind: "posture", ops: SET_ONLY },
  { pattern: "actors.*.kpis.*", kind: "number", ops: NUM_OPS, createIfMissing: true },
  { pattern: "actors.*.resources.*", kind: "number", ops: NUM_OPS, createIfMissing: true },
  { pattern: "actors.*.relationship", kind: "number", ops: NUM_OPS, createIfMissing: true, bounds: { min: -1, max: 1 } },
  { pattern: "actors.*.memo", kind: "string", ops: SET_ONLY },
  { pattern: "environment.macro.*", kind: "number", ops: NUM_OPS },
  { pattern: "environment.regulatory.flags", kind: "list", ops: LIST_OPS },
  { pattern: "environment.media.sentiment", kind: "number", ops: NUM_OPS, bounds: { min: -1, max: 1 } },
  { pattern: "environment.media.topStories", kind: "list", ops: LIST_OPS },
];

export interface PathVars {
  /** Replaces "$self". */
  self?: string;
  /** Replaces "$company". */
  companyId?: string;
}

export function splitPath(path: string): string[] {
  return path.split(".").filter((s) => s.length > 0);
}

/** Substitutes "$self" / "$company" tokens. Unresolved tokens stay (and will not match). */
export function resolvePathTokens(path: string, vars: PathVars = {}): string {
  return splitPath(path)
    .map((seg) => {
      if (seg === "$self" && vars.self) return vars.self;
      if (seg === "$company" && vars.companyId) return vars.companyId;
      return seg;
    })
    .join(".");
}

function matchSegs(pat: string[], segs: string[], pi: number, si: number): boolean {
  if (pi === pat.length) return si === segs.length;
  const p = pat[pi];
  if (p === "**") {
    for (let k = si + 1; k <= segs.length; k++) if (matchSegs(pat, segs, pi + 1, k)) return true;
    return false;
  }
  if (si >= segs.length) return false;
  if (p !== "*" && p !== segs[si]) return false;
  return matchSegs(pat, segs, pi + 1, si + 1);
}

/** Exact glob match ("*" = one segment, "**" = one or more segments). */
export function matchPattern(pattern: string, path: string, vars: PathVars = {}): boolean {
  return matchSegs(splitPath(resolvePathTokens(pattern, vars)), splitPath(path), 0, 0);
}

/** Scope match: like matchPattern, but a trailing "*" matches the rest of the path. */
export function matchScope(pattern: string, path: string, vars: PathVars = {}): boolean {
  const pat = splitPath(resolvePathTokens(pattern, vars));
  if (pat.length > 0 && pat[pat.length - 1] === "*") pat[pat.length - 1] = "**";
  return matchSegs(pat, splitPath(path), 0, 0);
}

/** The whitelist rule for a concrete path, if any. */
export function matchRule(path: string): PathRule | undefined {
  return EFFECT_WHITELIST.find((r) => matchPattern(r.pattern, path));
}

/**
 * Derived = recomputed by the state model: the derived company KPIs, and the company's own
 * market share (`market.shares.<companyId>`, needs `companyId`).
 */
export function isDerivedPath(path: string, companyId?: string): boolean {
  const segs = splitPath(path);
  if (segs.length === 3 && segs[0] === "company" && segs[1] === "kpis") return (DERIVED_COMPANY_KPIS as readonly string[]).includes(segs[2]);
  return companyId !== undefined && segs.length === 3 && segs[0] === "market" && segs[1] === "shares" && segs[2] === companyId;
}

export function hasForbiddenSegment(path: string): boolean {
  return path.split(".").some((s) => FORBIDDEN_SEGMENTS.has(s));
}

export type PathCheck = { ok: true; path: string; rule: PathRule } | { ok: false; path: string; reason: string };

/**
 * Full path check: token substitution → derived-KPI guard → whitelist → agent scope.
 * `scope` omitted = no scope restriction (whitelist only).
 */
export function checkPath(path: string, scope?: readonly string[], vars: PathVars = {}): PathCheck {
  if (hasForbiddenSegment(path)) return { ok: false, path, reason: `path "${path}" contains a forbidden segment` };
  const resolved = resolvePathTokens(path, vars);
  if (hasForbiddenSegment(resolved)) return { ok: false, path: resolved, reason: `path "${resolved}" contains a forbidden segment` };
  if (resolved.includes("$")) return { ok: false, path: resolved, reason: `unresolved token in path "${path}"` };
  if (isDerivedPath(resolved, vars.companyId)) {
    return { ok: false, path: resolved, reason: `"${resolved}" is a derived KPI, recomputed by the state model` };
  }
  const rule = matchRule(resolved);
  if (!rule) return { ok: false, path: resolved, reason: `path "${resolved}" is not whitelisted` };
  if (scope && !scope.some((p) => matchScope(p, resolved, vars))) {
    return { ok: false, path: resolved, reason: `path "${resolved}" is outside the agent scope [${scope.join(", ")}]` };
  }
  return { ok: true, path: resolved, rule };
}

/** Interface contract: true if the path is whitelisted (and inside `scope`, when given). */
export function isAllowedPath(path: string, scope?: readonly string[], vars: PathVars = {}): boolean {
  return checkPath(path, scope, vars).ok;
}

// ---------------------------------------------------------------------------
// Generic access by dotted path (plain objects only; leaves may be arrays).
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Own-property check that never reaches the prototype chain. */
export function hasOwnKey(obj: unknown, key: string): boolean {
  return isObj(obj) && !FORBIDDEN_SEGMENTS.has(key) && Object.hasOwn(obj, key);
}

/** Reads a value at a dotted path; undefined if any segment is missing. */
export function getAtPath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const seg of splitPath(path)) {
    if (Array.isArray(cur)) {
      const i = Number(seg);
      if (!Number.isInteger(i) || i < 0 || i >= cur.length) return undefined;
      cur = cur[i];
    } else if (isObj(cur)) {
      if (!hasOwnKey(cur, seg)) return undefined;
      cur = cur[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

/** Does the parent container of `path` exist (so the leaf can be written)? */
export function hasParent(root: unknown, path: string): boolean {
  const segs = splitPath(path);
  if (segs.length === 0 || segs.some((s) => FORBIDDEN_SEGMENTS.has(s))) return false;
  return isObj(getAtPath(root, segs.slice(0, -1).join(".")));
}

/** Writes a value at a dotted path, IN PLACE. Callers clone first. Returns false if the parent is missing. */
export function setAtPath(root: unknown, path: string, value: unknown): boolean {
  const segs = splitPath(path);
  if (segs.length === 0 || segs.some((s) => FORBIDDEN_SEGMENTS.has(s))) return false;
  const parent = getAtPath(root, segs.slice(0, -1).join("."));
  if (!isObj(parent)) return false;
  parent[segs[segs.length - 1]] = value;
  return true;
}

/**
 * Expands a pattern with "*" segments against an object, returning concrete paths that
 * exist plus the key matched by the FIRST "*" (used as {key} in templates).
 */
export function expandPattern(root: unknown, pattern: string): { path: string; key?: string; value: unknown }[] {
  const segs = splitPath(pattern);
  const out: { path: string; key?: string; value: unknown }[] = [];
  const walk = (node: unknown, i: number, acc: string[], key: string | undefined) => {
    if (i === segs.length) {
      out.push({ path: acc.join("."), key, value: node });
      return;
    }
    const seg = segs[i];
    if (seg === "*") {
      if (!isObj(node)) return;
      for (const k of Object.keys(node)) if (!FORBIDDEN_SEGMENTS.has(k)) walk(node[k], i + 1, [...acc, k], key ?? k);
      return;
    }
    if (isObj(node)) {
      if (!hasOwnKey(node, seg)) return;
      walk(node[seg], i + 1, [...acc, seg], key);
    } else if (Array.isArray(node) && Number.isInteger(Number(seg))) {
      const idx = Number(seg);
      if (idx < 0 || idx >= node.length) return;
      walk(node[idx], i + 1, [...acc, seg], key);
    }
  };
  walk(root, 0, [], undefined);
  return out;
}
