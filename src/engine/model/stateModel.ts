/**
 * PROMPT §9 state model: deterministic formulas ("AI decides, formulas keep the numbers honest").
 *
 * Two kinds of company KPIs:
 * - STOCK KPIs (`cash`, `awareness`, `nps`, `priceIndex`) carry over between quarters. Effects may
 *   move awareness/nps/priceIndex (e.g. a customer "trial" reaction, the price lever); cash is only
 *   booked by `advanceQuarter`. `recomputeDerived` only clamps them.
 * - DERIVED KPIs (everything else) are recomputed from inputs (`company.operating`, footprint,
 *   pipeline, commitments, strategy, actors, market, environment) every time. Nothing else may
 *   write them; whatever is written there is overwritten.
 *
 * `recomputeDerived` is idempotent and computes the CURRENT quarter's flows. `advanceQuarter`
 * closes the quarter: books cash, updates awareness, opens due stores, moves the clock.
 */
import type { CompetitorDef, GameContext, Kpis, KpiKey, WorldEvent, WorldState } from "../types";
import { entryModeOf, modelInputs, positioningOf, rentIndexOf, type ModelInputs } from "./params";

export const STOCK_KPI_KEYS = ["cash", "awareness", "nps", "priceIndex"] as const satisfies readonly KpiKey[];
export const DERIVED_KPI_KEYS = [
  "storesOpen",
  "storesPipeline",
  "revenueQ",
  "onlineRevenueQ",
  "b2bRevenueQ",
  "grossMarginPct",
  "opexQ",
  "ebitQ",
  "capexThisQ",
  "capexCommitted",
  "marketSharePct",
  "staff",
  "homeMarketStrain",
] as const satisfies readonly KpiKey[];

/**
 * homeMarketStrain = capex × capexUse + management × (managementLoad / bandwidth), where
 * capexUse = (capexThisQ + acquisitionsQ + home capex claims per Q) / capexCapacityQ.
 * Equal weights: capital and management attention are both "bandwidth". Engine structure, not data.
 */
export const STRAIN_WEIGHTS = { capex: 0.5, management: 0.5 } as const;
/** Revenue lost per unit of `operating.staffingGapPct` (a 20% gap costs 10% of store/online revenue). */
export const STAFFING_GAP_REVENUE_FACTOR = 0.5;
/** Engine-level sanity bounds; the industry pack's `clamps` on `company.kpis.*` tighten them. */
export const KPI_BOUNDS: Partial<Record<KpiKey, [number, number]>> = {
  awareness: [0, 1],
  nps: [-100, 100],
  priceIndex: [0.3, 3],
  grossMarginPct: [0, 95],
  homeMarketStrain: [0, 1.5],
  marketSharePct: [0, 100],
};
const MACRO_FACTOR_BOUNDS: [number, number] = [0.5, 1.5];
const MIN_CAPACITY_FACTOR = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

/** rampFactor(ageQuarters) from the pack curve; the last value holds after; 0 before opening. */
export function rampFactor(ageQ: number, ctx: GameContext): number {
  if (ageQ < 0) return 0;
  const curve = ctx.industry.levers.rampCurve.value;
  return curve[Math.min(Math.floor(ageQ), curve.length - 1)];
}

/** awarenessEffect(a) = effectMin + (effectMax − effectMin) × a. */
export function awarenessEffect(awareness: number, ctx: GameContext): number {
  const a = ctx.industry.awareness;
  return a.effectMin.value + (a.effectMax.value - a.effectMin.value) * clamp(awareness, 0, 1);
}

/** npsEffect = 1 + sensitivity × nps / 100. */
export function npsEffect(nps: number, ctx: GameContext): number {
  return 1 + (ctx.industry.nps.sensitivity.value * clamp(nps, -100, 100)) / 100;
}

/** marketingResponse(spend) = maxGainPerQ × (1 − exp(−spend / saturationSpendQ)). */
export function marketingResponse(spendQ: number, ctx: GameContext): number {
  const a = ctx.industry.awareness;
  if (spendQ <= 0) return 0;
  return a.maxGainPerQ.value * (1 - Math.exp(-spendQ / Math.max(1e-9, a.saturationSpendQ.value)));
}

function competitorDef(id: string, ctx: GameContext): CompetitorDef | undefined {
  return ctx.industry.competitors.find((c) => c.id === id);
}

function competitorActors(state: WorldState) {
  return Object.values(state.actors).filter((a) => a.type === "competitor");
}

/**
 * competitorPressure = Σ over competitor actors (postureWeight[posture] × aggressiveness × overlap),
 * clamped to ±maxCompetitorPressure. Aggressiveness/overlap come from the actor state's kpis
 * (agents can move them), falling back to the pack competitor definition.
 */
export function competitorPressure(state: WorldState, ctx: GameContext): number {
  const weights = ctx.industry.model.pressureWeights.value;
  const max = ctx.industry.model.maxCompetitorPressure.value;
  let sum = 0;
  for (const a of competitorActors(state)) {
    const def = competitorDef(a.id, ctx);
    const aggr = a.kpis.aggressiveness ?? def?.aggressiveness.value ?? 0;
    const overlap = a.kpis.overlap ?? def?.overlap.value ?? 0;
    sum += (weights[a.posture] ?? 0) * aggr * overlap;
  }
  return clamp(sum, -max, max);
}

/**
 * The market leader's current price index (the reference for the company's relative price):
 * the competitor with the largest market share. If the leader cuts prices, the company's
 * relative price rises and its competitiveness falls.
 */
export function leaderPriceIndex(state: WorldState, ctx: GameContext): number {
  const comps = competitorActors(state);
  if (comps.length === 0) return 1;
  const share = (id: string) => state.market.shares[id] ?? competitorDef(id, ctx)?.marketSharePct.value ?? 0;
  const leader = comps.reduce((best, a) => (share(a.id) > share(best.id) ? a : best));
  const pi = leader.kpis.priceIndex ?? competitorDef(leader.id, ctx)?.priceIndex.value ?? 1;
  return pi > 0 ? pi : 1;
}

/** macroFactor = 1 + ccSens × (confidence − baseline) − rateSens × (rate − baseline), clamped. */
export function macroFactor(state: WorldState, ctx: GameContext): number {
  const s = ctx.industry.model.macroSensitivity;
  const m = state.environment.macro;
  const base = ctx.country.macro;
  const f =
    1 +
    s.consumerConfidence.value * (m.consumerConfidence - base.consumerConfidence.value) -
    s.interestRate.value * (m.interestRatePct - base.interestRatePct.value);
  return clamp(f, MACRO_FACTOR_BOUNDS[0], MACRO_FACTOR_BOUNDS[1]);
}

/** competitiveness = clamp((1/relPrice)^elasticity × awarenessEffect × npsEffect × (1 − pressure), min, max). */
export function competitiveness(state: WorldState, ctx: GameContext): number {
  const k = state.company.kpis;
  const rel = clamp(k.priceIndex, 0.01, 100) / leaderPriceIndex(state, ctx);
  const raw =
    Math.pow(1 / rel, ctx.industry.levers.priceElasticity.value) *
    awarenessEffect(k.awareness, ctx) *
    npsEffect(k.nps, ctx) *
    (1 - competitorPressure(state, ctx));
  return clamp(raw, ctx.industry.model.competitivenessMin.value, ctx.industry.model.competitivenessMax.value);
}

/** "Q1 2027"-style label and quarter for a round, from the calendar anchor. */
export function quarterLabelFor(startYear: number, startQuarter: number, round: number): { label: string; quarter: 1 | 2 | 3 | 4 } {
  const idx = startQuarter - 1 + round;
  const quarter = ((((idx % 4) + 4) % 4) + 1) as 1 | 2 | 3 | 4;
  const year = startYear + Math.floor(idx / 4);
  return { label: `Q${quarter} ${year}`, quarter };
}

/** Commitments binding in the state's current round. */
export function commitmentsInForce(state: WorldState) {
  const r = state.meta.round;
  return state.company.commitments.filter((c) => c.status === "active" && c.madeRound <= r && (c.untilRound ?? Infinity) >= r);
}

/** The company has a presence in the target market (stores open/decided or an online channel). */
export function isPresent(state: WorldState): boolean {
  const stores = state.company.footprint.reduce((s, f) => s + f.stores, 0) + state.company.pipeline.reduce((s, p) => s + p.stores, 0);
  const ch = state.company.strategy.channels;
  return stores > 0 || ch.includes("ecommerce") || ch.includes("marketplace");
}

/** End-of-quarter cash if the quarter closed now (before any further decisions). */
export function projectedCash(state: WorldState): number {
  const k = state.company.kpis;
  const op = state.company.operating;
  return k.cash + k.ebitQ - k.capexThisQ - op.acquisitionsQ + op.financingQ;
}

/** Optional input from the coming schema fix (default 0). */
function staffingGap(state: WorldState): number {
  const v = (state.company.operating as { staffingGapPct?: number }).staffingGapPct;
  return clamp(typeof v === "number" ? v : 0, 0, 1);
}

// ---------------------------------------------------------------------------
// Breakdown (every intermediate number, for tests, UI tooltips and the report)
// ---------------------------------------------------------------------------

export interface ModelBreakdown {
  present: boolean;
  competitiveness: number;
  competitorPressure: number;
  leaderPriceIndex: number;
  macroFactor: number;
  serviceFactor: number;
  capacityFactor: number;
  storeRevenueQ: number;
  onlineRevenueQ: number;
  b2bRevenueQ: number;
  revenueQ: number;
  storeGmPct: number;
  grossMarginPct: number;
  priceCutEffectPct: number;
  storeOpexQ: number;
  staffCostQ: number;
  hqCostQ: number;
  commitmentCostsQ: number;
  opexQ: number;
  ebitQ: number;
  storesOpen: number;
  storesPipeline: number;
  staff: number;
  capexThisQ: number;
  capexCommitted: number;
  capexUse: number;
  managementLoad: number;
  homeMarketStrain: number;
  strainPenaltyPct: number;
}

export function modelBreakdown(state: WorldState, ctx: GameContext, p: ModelInputs = modelInputs(ctx)): ModelBreakdown {
  const co = state.company;
  const k = co.kpis;
  const op = co.operating;
  const round = state.meta.round;
  const mode = entryModeOf(state, ctx);
  const pos = positioningOf(state, ctx);
  const present = isPresent(state);
  const gap = staffingGap(state);
  const gapRevenue = 1 - STAFFING_GAP_REVENUE_FACTOR * gap;

  const storesOpen = co.footprint.reduce((s, f) => s + f.stores, 0);
  const storesPipeline = co.pipeline.reduce((s, e) => s + e.stores, 0);
  const pipelineHiring = co.pipeline.filter((e) => e.decidedRound <= round).reduce((s, e) => s + e.stores, 0);

  const comp = competitiveness(state, ctx);
  const macro = macroFactor(state, ctx);
  const season = state.market.seasonFactor;
  const cap = op.logisticsCapacityStores;
  const capacityFactor = storesOpen > cap ? Math.max(MIN_CAPACITY_FACTOR, cap > 0 ? cap / storesOpen : 0) : 1;
  const serviceFactor = clamp(op.serviceLevel, 0, 1.5) * capacityFactor;
  const revShare = (mode?.revenueSharePct.value ?? 100) / 100;
  const demand = Math.max(0, op.demandMult);

  // Stores
  let storeRevenueQ = 0;
  let b2bRevenueQ = 0;
  let storeOpexQ = 0;
  const b2bOn = co.strategy.channels.includes("b2b");
  for (const f of co.footprint) {
    const age = round - f.openedRound;
    storeRevenueQ += f.stores * p.matureRevenuePerStoreQ * rampFactor(age, ctx) * comp * season * macro * demand * serviceFactor * revShare * gapRevenue;
    if (b2bOn && age >= 0) b2bRevenueQ += f.stores * p.b2b.revenuePerStoreQ * Math.min(1, (age + 1) / p.b2b.rampQuarters) * macro;
    const rentIdx = rentIndexOf(f.city, ctx);
    storeOpexQ += f.stores * p.opexPerStoreQ * (p.rentShareOfOpex * rentIdx + (1 - p.rentShareOfOpex)) * op.costMult;
  }

  // Online: (base online-only revenue + store revenue × shareParam × awareness) × channel uplifts
  const ch = co.strategy.channels;
  let onlineRevenueQ = 0;
  if (ch.includes("ecommerce") || ch.includes("marketplace")) {
    const uplift =
      (ch.includes("click_collect") && storesOpen > 0 ? p.online.clickCollectUplift : 1) * (ch.includes("marketplace") ? p.online.marketplaceUplift : 1);
    const base = p.online.baseRevenueQ * comp * season * macro * demand * clamp(op.serviceLevel, 0, 1.5) * gapRevenue;
    onlineRevenueQ = (base + storeRevenueQ * p.online.shareParam * clamp(k.awareness, 0, 1)) * uplift;
  }
  const revenueQ = storeRevenueQ + onlineRevenueQ + b2bRevenueQ;

  // Gross margin: baseGM + entry/positioning deltas − priceCutEffect − termsSqueeze + privateLabel, then channel mix
  const posPI = pos?.priceIndex.value ?? 1;
  const priceCutEffectPct = (p.margin.priceCutGmSensitivity * (posPI - k.priceIndex)) / 0.01;
  const storeGmPct =
    p.margin.baseGmPct +
    (mode?.gmDeltaPct.value ?? 0) +
    (pos?.gmDeltaPct.value ?? 0) -
    priceCutEffectPct -
    op.termsSqueezePct +
    clamp(op.privateLabelPct, 0, p.margin.maxPrivateLabelPct);
  const gmRaw =
    revenueQ > 0
      ? (storeRevenueQ * storeGmPct + onlineRevenueQ * (storeGmPct + p.online.marginDeltaPct) + b2bRevenueQ * (storeGmPct + p.b2b.marginDeltaPct)) / revenueQ
      : storeGmPct;
  const gmBounds = kpiBounds("grossMarginPct", ctx);
  const grossMarginPct = clamp(gmRaw, gmBounds[0], gmBounds[1]);

  // People and costs (opexPerStoreQ excludes staff)
  const staff = ((present ? p.hqStaff : 0) + p.staffPerStore * (storesOpen + pipelineHiring)) * (1 - gap);
  const staffCostQ = staff * p.staffCostPerHeadQ * op.wageMult;
  const hqCostQ = present ? p.countryHqFixedCostQ * op.costMult : 0;
  const inForce = commitmentsInForce(state);
  const commitmentCostsQ = inForce.reduce((s, c) => s + (c.amountPerQ ?? 0), 0);
  const opexQ = storeOpexQ + staffCostQ + hqCostQ + op.marketingQ + op.extraCostsQ + commitmentCostsQ;
  const ebitQ = (revenueQ * grossMarginPct) / 100 - opexQ;

  // Capex: paid in the decision quarter; "committed" = decided but not yet booked against cash
  const capexCommitments = co.commitments.filter((c) => c.kind === "capex" && c.status === "active");
  const capexThisQ =
    co.pipeline.filter((e) => e.decidedRound === round).reduce((s, e) => s + e.stores * e.capexPerStore, 0) +
    capexCommitments.filter((c) => c.madeRound === round).reduce((s, c) => s + (c.amount ?? 0), 0);
  const capexCommitted =
    co.pipeline.filter((e) => e.decidedRound >= round).reduce((s, e) => s + e.stores * e.capexPerStore, 0) +
    capexCommitments.filter((c) => c.madeRound >= round).reduce((s, c) => s + (c.amount ?? 0), 0);

  // homeMarketStrain
  const capexUse = (capexThisQ + op.acquisitionsQ + p.homeCapexClaimQ) / p.capexCapacityQ;
  const managementLoad = Math.max(
    0,
    p.homeManagementLoad +
      (present ? (mode?.managementLoad.value ?? p.managementLoad.entryBase) : 0) +
      p.managementLoad.perActiveMove * co.strategy.activeMoves.length +
      p.managementLoad.perStoreOpening * storesPipeline +
      op.managementLoad,
  );
  const strainBounds = kpiBounds("homeMarketStrain", ctx);
  const homeMarketStrain = clamp(
    STRAIN_WEIGHTS.capex * capexUse + STRAIN_WEIGHTS.management * (managementLoad / p.bandwidth),
    strainBounds[0],
    strainBounds[1],
  );
  const strainPenaltyPct = homeMarketStrain > 1 ? ((homeMarketStrain - 1) / 0.1) * p.strainPenaltyPctPerTenth : 0;

  return {
    present,
    competitiveness: comp,
    competitorPressure: competitorPressure(state, ctx),
    leaderPriceIndex: leaderPriceIndex(state, ctx),
    macroFactor: macro,
    serviceFactor,
    capacityFactor,
    storeRevenueQ,
    onlineRevenueQ,
    b2bRevenueQ,
    revenueQ,
    storeGmPct,
    grossMarginPct,
    priceCutEffectPct,
    storeOpexQ,
    staffCostQ,
    hqCostQ,
    commitmentCostsQ,
    opexQ,
    ebitQ,
    storesOpen,
    storesPipeline,
    staff,
    capexThisQ,
    capexCommitted,
    capexUse,
    managementLoad,
    homeMarketStrain,
    strainPenaltyPct,
  };
}

/** Engine bounds tightened by the pack clamps on exactly `company.kpis.<key>`. */
export function kpiBounds(key: KpiKey, ctx: GameContext): [number, number] {
  let [lo, hi] = KPI_BOUNDS[key] ?? [-Infinity, Infinity];
  for (const c of ctx.industry.clamps) {
    if (c.path !== `company.kpis.${key}`) continue;
    if (c.min !== undefined) lo = Math.max(lo, c.min);
    if (c.max !== undefined) hi = Math.min(hi, c.max);
  }
  return [lo, hi];
}

// ---------------------------------------------------------------------------
// recomputeDerived / advanceQuarter
// ---------------------------------------------------------------------------

function strainEventId(round: number) {
  return `ev-r${round}-home-strain`;
}

/** Recomputes every derived KPI (and market shares, home KPIs) from the inputs. Pure and idempotent. */
export function recomputeDerived(state: WorldState, ctx: GameContext): WorldState {
  const s = structuredClone(state);
  const p = modelInputs(ctx);
  const k = s.company.kpis;
  for (const key of STOCK_KPI_KEYS) {
    const [lo, hi] = kpiBounds(key, ctx);
    k[key] = clamp(k[key], lo, hi);
  }
  const b = modelBreakdown(s, ctx, p);
  const derived: Pick<Kpis, (typeof DERIVED_KPI_KEYS)[number]> = {
    storesOpen: b.storesOpen,
    storesPipeline: b.storesPipeline,
    revenueQ: b.revenueQ,
    onlineRevenueQ: b.onlineRevenueQ,
    b2bRevenueQ: b.b2bRevenueQ,
    grossMarginPct: b.grossMarginPct,
    opexQ: b.opexQ,
    ebitQ: b.ebitQ,
    capexThisQ: b.capexThisQ,
    capexCommitted: b.capexCommitted,
    marketSharePct: 0,
    staff: b.staff,
    homeMarketStrain: b.homeMarketStrain,
  };
  const shareBounds = kpiBounds("marketSharePct", ctx);
  derived.marketSharePct = s.market.sizeQ > 0 ? clamp((b.revenueQ / s.market.sizeQ) * 100, shareBounds[0], shareBounds[1]) : 0;
  Object.assign(k, derived);

  // Market shares: the company's share is computed; "others" absorbs the difference (sum = 100).
  const id = s.meta.companyId;
  const shares = s.market.shares;
  const ms = Math.min(100, derived.marketSharePct);
  const restKeys = Object.keys(shares).filter((x) => x !== id && x !== "others");
  const rest = restKeys.reduce((sum, x) => sum + shares[x], 0);
  if (rest + ms <= 100) {
    shares.others = 100 - rest - ms;
  } else {
    const scale = rest > 0 ? (100 - ms) / rest : 0;
    for (const x of restKeys) shares[x] *= scale;
    shares.others = 0;
  }
  shares[id] = ms;

  // Home market (tracked lightly): baseline from the company profile, penalised when strain > 1.
  const pct = b.strainPenaltyPct;
  s.company.homeKpis = {
    revenueQ: p.homeRevenueQ * (1 - pct / 100),
    ebitQ: p.homeEbitQ - ((p.homeRevenueQ * pct) / 100) * (p.homeGmPct / 100),
    rolloutPace: b.homeMarketStrain > 1 ? Math.max(0, 1 - (b.homeMarketStrain - 1)) : 1,
    strainPenaltyPct: pct,
  };
  const evId = strainEventId(s.meta.round);
  if (b.homeMarketStrain > 1 && !s.eventLog.some((e) => e.id === evId)) {
    const ev: WorldEvent = {
      id: evId,
      round: s.meta.round,
      wave: 0,
      source: "model",
      type: "derived",
      title: "Home market under strain",
      description: `Home-market strain ${b.homeMarketStrain.toFixed(2)} > 1: capital and management attention are overstretched; home revenue −${pct.toFixed(1)}%, home rollout slows.`,
      effects: [],
      evidence: [{ kind: "data", ref: "model.homeMarketStrain", confidence: "estimate" }],
      timestamp: `round-${s.meta.round}`,
      visibility: "private",
    };
    s.eventLog.push(ev);
  }
  return s;
}

/**
 * Closes the current quarter and opens the next one:
 * cash(t+1) = cash + ebitQ − capexThisQ − acquisitionsQ + financingQ; awareness(t+1) =
 * awareness × (1 − decay) + marketingResponse(marketingQ); one-off flows reset; one-off capex and
 * expired commitments fulfilled; due pipeline stores open; round, quarter label, season and market
 * size advance; finished moves leave `activeMoves`. Temporary effects are NOT expired here
 * (world/effects.ts `expireTemporaryEffects` does that).
 */
export function advanceQuarter(state: WorldState, ctx: GameContext): WorldState {
  const s = recomputeDerived(state, ctx);
  const p = modelInputs(ctx);
  const co = s.company;
  const k = co.kpis;
  const op = co.operating;
  const round = s.meta.round;
  const next = round + 1;

  k.cash = k.cash + k.ebitQ - k.capexThisQ - op.acquisitionsQ + op.financingQ;
  k.awareness = clamp(k.awareness * (1 - p.awareness.decayPerQ) + marketingResponse(op.marketingQ, ctx), 0, 1);
  op.financingQ = 0;
  op.acquisitionsQ = 0;

  for (const c of co.commitments) {
    if (c.status !== "active") continue;
    if (c.kind === "capex" && c.madeRound <= round && c.amountPerQ === undefined) c.status = "fulfilled";
    else if (c.untilRound !== undefined && c.untilRound < next) c.status = c.terms?.scheduled === "conditional" ? "cancelled" : "fulfilled";
  }

  const due = co.pipeline.filter((e) => e.opensRound <= next);
  co.pipeline = co.pipeline.filter((e) => e.opensRound > next);
  for (const e of due) {
    const openedRound = e.acquired ? e.opensRound - (p.ramp.length - 1) : e.opensRound;
    const existing = co.footprint.find((f) => f.city === e.city && f.openedRound === openedRound);
    if (existing) existing.stores += e.stores;
    else co.footprint.push({ city: e.city, stores: e.stores, openedRound });
  }

  const liveMoveIds = new Set<string>([
    ...co.pipeline.map((e) => e.sourceMoveId ?? ""),
    // Untriggered conditional actions don't keep a move active (no management load until triggered).
    ...co.commitments.filter((c) => c.status === "active" && c.terms?.scheduled !== "conditional").map((c) => c.sourceMoveId ?? ""),
  ]);
  co.strategy.activeMoves = co.strategy.activeMoves.filter((m) => liveMoveIds.has(m.id));

  s.meta.round = next;
  const q = quarterLabelFor(s.meta.startYear, s.meta.startQuarter, next);
  s.meta.quarterLabel = q.label;
  const season = ctx.industry.seasonCalendar.find((e) => e.quarter === q.quarter);
  if (season) {
    s.environment.season = season.seasonId;
    s.market.seasonFactor = season.seasonFactor.value;
  }
  s.market.sizeQ = s.market.sizeQ * (1 + s.market.growthPctYoY / 100 / 4);
  return recomputeDerived(s, ctx);
}
