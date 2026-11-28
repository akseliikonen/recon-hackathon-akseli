// POST /api/game/preview: live year-1 capex/cash preview for the entry setup screen.
// Ruling: applyMove, then 4 x (advanceQuarter -> expireTemporaryEffects -> runScheduledActions),
// no actor reactions, no randomness. cashStart is the company's cash stock, never the envelope.
import { advanceQuarter, applyMove, checkFeasibility, recomputeDerived, runScheduledActions, type ApplyEffectsFn } from "../engine/model";
import { applyEffects, expireTemporaryEffects } from "../engine/world";
import type { Assumption, GameContext, Move, WorldState } from "../engine/types";
import type { EntryPreview } from "./types";

export const PREVIEW_QUARTERS = 4;

/** The real applyEffects, recomputing derived KPIs after every call (as the round pipeline does). */
const leverApplyEffects: ApplyEffectsFn = (state, effects, ctx, opts) =>
  applyEffects(state, effects, ctx, { ...opts, recompute: recomputeDerived });

const footprintStores = (s: WorldState) => s.company.footprint.reduce((n, f) => n + f.stores, 0);

/** capexEnvelope param of the move's actions, else the move's / state's entry budget assumption. */
function findEnvelope(state: WorldState, move: Move): number | undefined {
  for (const a of move.actions) {
    const v = a.params?.capexEnvelope;
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  const budget = [...(move.assumptions ?? []), ...state.company.assumptions].find((a) => a.id === "as-entryBudget" || a.category === "budget");
  return typeof budget?.value === "number" ? budget.value : undefined;
}

export function previewEntry(state: WorldState, move: Move, ctx: GameContext): EntryPreview {
  const deps = { applyEffects: leverApplyEffects };
  const warnings: string[] = [];
  const assumptions: Assumption[] = [];
  const addWarnings = (ws: string[]) => {
    for (const w of ws) if (!warnings.includes(w)) warnings.push(w);
  };
  const addAssumptions = (as: Assumption[]) => {
    for (const a of as) if (!assumptions.some((x) => x.id === a.id)) assumptions.push(a);
  };

  const feas = checkFeasibility(state, move, ctx, deps);
  addWarnings(feas.warnings);
  addAssumptions(feas.requiredAssumptions);

  const applied = applyMove(state, move, ctx, deps);
  addWarnings(applied.warnings);
  addAssumptions(applied.requiredAssumptions);
  addAssumptions(move.assumptions ?? []);

  const cashStart = state.company.kpis.cash;
  let s = applied.state;
  const quarters: EntryPreview["quarters"] = [];
  let peakStrain = s.company.kpis.homeMarketStrain;

  for (let q = 0; q < PREVIEW_QUARTERS; q++) {
    const k = s.company.kpis;
    const label = s.meta.quarterLabel;
    const trading = footprintStores(s);
    const row = { quarterLabel: label, storesOpen: trading, capex: k.capexThisQ, revenue: k.revenueQ, ebit: k.ebitQ };
    peakStrain = Math.max(peakStrain, k.homeMarketStrain);

    s = advanceQuarter(s, ctx);
    const cashEnd = s.company.kpis.cash;
    const storesOpening = footprintStores(s) - trading;
    s = expireTemporaryEffects(s);
    const sched = runScheduledActions(s, ctx, deps);
    addWarnings(sched.warnings);
    s = recomputeDerived(sched.state, ctx);
    quarters.push({ ...row, storesOpening, cashEnd });
  }
  peakStrain = Math.max(peakStrain, s.company.kpis.homeMarketStrain);

  const sum = (f: (x: EntryPreview["quarters"][number]) => number) => quarters.reduce((n, x) => n + f(x), 0);
  const envelope = findEnvelope(state, move);
  const totals: EntryPreview["totals"] = {
    capexYear1: sum((x) => x.capex),
    ...(envelope !== undefined ? { capexEnvelope: envelope } : {}),
    cashStart,
    cashEndYear1: quarters[quarters.length - 1].cashEnd,
    cashLow: Math.min(...quarters.map((x) => x.cashEnd)),
    storesEndYear1: footprintStores(s),
    revenueYear1: sum((x) => x.revenue),
    ebitYear1: sum((x) => x.ebit),
    peakHomeMarketStrain: peakStrain,
  };
  if (envelope !== undefined && totals.capexYear1 > envelope) {
    addWarnings([`Year-1 capex (${Math.round(totals.capexYear1).toLocaleString("en-US")}) exceeds the chosen envelope (${Math.round(envelope).toLocaleString("en-US")}).`]);
  }
  return { quarters, totals, warnings, assumptions };
}
