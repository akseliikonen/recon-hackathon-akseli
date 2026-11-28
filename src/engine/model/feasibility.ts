/**
 * PROMPT §4.3 feasibility check: cash, logistics capacity, management bandwidth
 * (homeMarketStrain), regulatory flags. Infeasible moves are NOT blocked: they get warnings and
 * the assumptions needed to proceed (e.g. "assumes 4.2M extra financing is secured").
 *
 * The move is projected with `applyMove` + `recomputeDerived`. Pass the real effect reducer in
 * `deps` to project with whitelist/clamps; otherwise an unclamped local projection is used
 * (feasibility only — the real application always goes through world/effects.ts).
 * Only problems the move creates or worsens are reported.
 */
import type { Assumption, Effect, GameContext, LeverId, Move, RegulationItem, WorldState } from "../types";
import { applyMove, findLeverAction, type ApplyEffectsFn, type LeverDeps } from "./levers";
import { modelInputs } from "./params";
import { projectedCash, recomputeDerived } from "./stateModel";

export type FeasibilityIssueKind = "cash" | "debt_capacity" | "capacity" | "management" | "regulatory";

export interface FeasibilityIssue {
  kind: FeasibilityIssueKind;
  message: string;
  /** Size of the gap (currency for cash, stores for capacity, strain units for management). */
  amount?: number;
  flag?: string;
}

export interface FeasibilityCheck {
  /** false when any cash/capacity/management/regulatory issue is found (never a block). */
  feasible: boolean;
  warnings: string[];
  requiredAssumptions: Assumption[];
  issues: FeasibilityIssue[];
}

/** Regulation areas → levers they constrain. Flags without a linked item constrain every substantive move. */
const AREA_LEVERS: Partial<Record<RegulationItem["area"], LeverId[]>> = {
  permits: ["capacity", "location"],
  competition: ["partnership", "price"],
  consumer_protection: ["price", "marketing", "channel"],
  language: ["marketing", "channel", "capacity", "location"],
  labour: ["people", "capacity", "location", "exit"],
  tax: ["finance", "partnership"],
  environment: ["capacity", "location", "operations"],
  product: ["assortment", "channel"],
};

/** Unclamped dot-path projection (numbers: add/mul/set; string lists: push/remove; strings: set). */
const projectEffects: ApplyEffectsFn = (state, effects) => {
  const s = structuredClone(state);
  const applied: Effect[] = [];
  const rejected: { effect: Effect; reason: string }[] = [];
  for (const e of effects) {
    const keys = e.path.split(".");
    let obj = s as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) obj = (obj?.[k] ?? undefined) as Record<string, unknown>;
    const last = keys[keys.length - 1];
    const cur = obj?.[last];
    if (obj === undefined || cur === undefined) {
      rejected.push({ effect: e, reason: "unknown path (projection)" });
      continue;
    }
    if (Array.isArray(cur)) {
      if (e.op === "push" && !cur.includes(e.value)) cur.push(e.value);
      else if (e.op === "remove") obj[last] = cur.filter((v) => v !== e.value);
    } else if (typeof cur === "number" && typeof e.value === "number") {
      obj[last] = e.op === "add" ? cur + e.value : e.op === "mul" ? cur * e.value : e.op === "set" ? e.value : cur;
    } else if (e.op === "set") obj[last] = e.value;
    applied.push(e);
  }
  return { state: s, applied, rejected };
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** Net outflow of deferred (next_quarter) acquisition/financing effects not yet booked. */
function deferredCashNeed(s: WorldState): number {
  let need = 0;
  for (const c of s.company.commitments) {
    if (c.status !== "active" || c.terms?.scheduled !== "effects") continue;
    for (const e of JSON.parse(String(c.terms.effects ?? "[]")) as Effect[]) {
      if (e.op !== "add" || typeof e.value !== "number") continue;
      if (e.path === "company.operating.acquisitionsQ") need += e.value;
      if (e.path === "company.operating.financingQ") need -= e.value;
    }
  }
  return need;
}

function needCash(s: WorldState): number {
  // End-of-quarter cash minus capex and deferred deals decided for later quarters (capital can't be spent twice).
  const future = s.company.kpis.capexCommitted - s.company.kpis.capexThisQ;
  return projectedCash(s) - Math.max(0, future) - deferredCashNeed(s);
}

export function checkFeasibility(state: WorldState, move: Move, ctx: GameContext, deps?: Partial<LeverDeps>): FeasibilityCheck {
  const p = modelInputs(ctx);
  const before = recomputeDerived(state, ctx);
  const proj = applyMove(before, move, ctx, { applyEffects: deps?.applyEffects ?? projectEffects });
  const after = proj.state;
  const id = move.id;
  const issues: FeasibilityIssue[] = [];
  const assumptions: Assumption[] = [];
  const assume = (key: string, text: string, extra: Partial<Assumption>) =>
    assumptions.push({ id: `as-feas-${id}-${key}`, text, confidence: "assumption", provenance: "inferred", owner: "feasibility", editable: true, createdRound: state.meta.round, ...extra });

  // Cash
  const cashBefore = needCash(before);
  const cashAfter = needCash(after);
  if (cashAfter < 0 && cashAfter < cashBefore - 1e-6) {
    const shortfall = -cashAfter;
    const k = after.company.kpis;
    issues.push({
      kind: "cash",
      amount: shortfall,
      message: `Cash shortfall of ${fmt(shortfall)} by the end of the quarter (cash ${fmt(k.cash)}, EBIT ${fmt(k.ebitQ)}, capex ${fmt(k.capexCommitted)}, acquisitions ${fmt(after.company.operating.acquisitionsQ)}, financing ${fmt(after.company.operating.financingQ)}).`,
    });
    assume("cash", `Assumes ${fmt(shortfall)} extra financing is secured before the capex is due`, {
      category: "financing",
      value: Math.round(shortfall),
      affects: ["company.operating.financingQ"],
    });
    const raised = after.company.commitments.filter((c) => c.kind === "financing" && c.status === "active").reduce((s, c) => s + (c.amount ?? 0), 0);
    const room = p.debtCapacity - raised;
    if (shortfall > room) {
      issues.push({ kind: "debt_capacity", amount: shortfall - room, message: `The shortfall exceeds the remaining debt capacity (${fmt(Math.max(0, room))}).` });
      assume("equity", `Assumes ${fmt(shortfall - Math.max(0, room))} beyond debt capacity is raised (equity or new lenders)`, { category: "financing", value: Math.round(shortfall - Math.max(0, room)) });
    }
  }

  // Logistics capacity (U7: capacity can't be exceeded without an operational change)
  const stores = (s: WorldState) => s.company.kpis.storesOpen + s.company.kpis.storesPipeline;
  const capAfter = after.company.operating.logisticsCapacityStores;
  const overAfter = stores(after) - capAfter;
  const overBefore = stores(before) - before.company.operating.logisticsCapacityStores;
  if (overAfter > 0 && overAfter > overBefore) {
    issues.push({ kind: "capacity", amount: overAfter, message: `${stores(after)} stores exceed the logistics capacity of ${capAfter} stores by ${overAfter}.` });
    assume("capacity", `Assumes logistics capacity for ${overAfter} more stores is added in time (local DC or 3PL)`, {
      category: "operations",
      value: overAfter,
      affects: ["company.operating.logisticsCapacityStores"],
    });
  }

  // Management bandwidth
  const strainAfter = after.company.kpis.homeMarketStrain;
  if (strainAfter > 1 && strainAfter > before.company.kpis.homeMarketStrain + 1e-9) {
    issues.push({
      kind: "management",
      amount: strainAfter - 1,
      message: `Home-market strain rises to ${strainAfter.toFixed(2)} (> 1): capital and management bandwidth are overstretched; the home market slows.`,
    });
    assume("bandwidth", "Assumes extra management bandwidth (e.g. a local country manager) or accepts a slower home-market rollout", {
      category: "management",
      affects: ["company.operating.managementLoad"],
    });
  }

  // Regulatory flags
  const flags = state.environment.regulatory.flags;
  if (flags.length > 0) {
    const levers = new Set(move.actions.filter((a) => a.lever !== "none" && findLeverAction(a.lever, a.action)).map((a) => a.lever));
    const items = [...ctx.country.regulation, ...ctx.industry.regulation];
    for (const flag of flags) {
      const linked = items.filter((r) => r.flag === flag);
      const relevant =
        linked.length === 0 ? levers.size > 0 : linked.some((r) => (AREA_LEVERS[r.area] ?? [...levers]).some((l) => levers.has(l)));
      if (!relevant) continue;
      const title = linked[0]?.title ?? flag.replace(/_/g, " ");
      issues.push({ kind: "regulatory", flag, message: `Regulatory flag active: ${title} (${flag}) may block or delay this move.` });
      assume(`reg-${flag}`, `Assumes "${title}" does not block or delay the move`, { category: "regulatory", value: flag });
    }
  }

  const warnings = [...issues.map((i) => i.message), ...proj.warnings];
  const requiredAssumptions = [...assumptions, ...proj.requiredAssumptions];
  return { feasible: issues.length === 0, warnings, requiredAssumptions, issues };
}
