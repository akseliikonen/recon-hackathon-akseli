/**
 * Reads the plain numbers the state model needs out of the packs (Fact values → numbers).
 * Everything company/country/industry specific comes from here; the formulas in
 * stateModel.ts only see these parameters.
 */
import type { CityDef, EntryModeDef, GameContext, PositioningPreset, WorldState } from "../types";

export interface ModelInputs {
  ramp: number[];
  matureRevenuePerStoreQ: number;
  /** Excludes staff (controller ruling); rent share is scaled by the city rent index. */
  opexPerStoreQ: number;
  rentShareOfOpex: number;
  capexPerStore: number;
  openingLeadTimeQ: number;
  staffPerStore: number;
  hqStaff: number;
  countryHqFixedCostQ: number;
  staffCostPerHeadQ: number;
  priceElasticity: number;
  closeStoreCost: number;
  acquisitionCostPerStore: number;
  dcCapex: number;
  dcOpexQ: number;
  dcCapacityStores: number;
  awareness: { initial: number; decayPerQ: number; maxGainPerQ: number; saturationSpendQ: number; effectMin: number; effectMax: number };
  npsSensitivity: number;
  online: { shareParam: number; clickCollectUplift: number; marketplaceUplift: number; baseRevenueQ: number; marginDeltaPct: number };
  b2b: { revenuePerStoreQ: number; rampQuarters: number; marginDeltaPct: number };
  margin: { baseGmPct: number; priceCutGmSensitivity: number; maxPrivateLabelPct: number };
  competitivenessMin: number;
  competitivenessMax: number;
  pressureWeights: Record<string, number>;
  maxCompetitorPressure: number;
  macroSensitivity: { consumerConfidence: number; interestRate: number };
  /** Baselines for the macro factor (country pack). */
  macroBaseline: { consumerConfidence: number; interestRatePct: number };
  managementLoad: { perStoreOpening: number; perActiveMove: number; entryBase: number };
  strainPenaltyPctPerTenth: number;
  bandwidth: number;
  capexCapacityQ: number;
  /** Home-market capex claim per quarter from internal priorities (game currency). */
  homeCapexClaimQ: number;
  /** Home-market management load from internal priorities. */
  homeManagementLoad: number;
  /** Home-market baseline per quarter (game currency). */
  homeRevenueQ: number;
  homeEbitQ: number;
  homeGmPct: number;
  /** Company currency → game currency. */
  fx: number;
  debtCapacity: number;
}

/** Company money → game currency. `fxRates[gameCurrency]` = game units per 1 company unit. */
export function companyFx(ctx: GameContext): number {
  const game = ctx.industry.currency;
  if (ctx.company.currency === game) return 1;
  return ctx.company.fxRates?.[game] ?? 1;
}

export function modelInputs(ctx: GameContext): ModelInputs {
  const { industry: ind, company: co, country } = ctx;
  const L = ind.levers;
  const fx = companyFx(ctx);
  const homeCapexClaimQ = co.internalPriorities.reduce((s, p) => s + (p.capexClaimAnnual?.value ?? 0), 0) * fx / 4;
  const homeManagementLoad = co.internalPriorities.reduce((s, p) => s + p.managementLoad.value, 0);
  return {
    ramp: L.rampCurve.value,
    matureRevenuePerStoreQ: L.matureRevenuePerStoreQ.value,
    opexPerStoreQ: L.opexPerStoreQ.value,
    rentShareOfOpex: L.rentShareOfOpex.value,
    capexPerStore: L.capexPerStore.value,
    openingLeadTimeQ: Math.max(1, Math.round(L.openingLeadTimeQ.value)),
    staffPerStore: L.staffPerStore.value,
    hqStaff: L.hqStaff.value,
    countryHqFixedCostQ: L.countryHqFixedCostQ.value,
    staffCostPerHeadQ: L.staffCostPerHeadQ.value,
    priceElasticity: L.priceElasticity.value,
    closeStoreCost: L.closeStoreCost.value,
    acquisitionCostPerStore: L.acquisitionCostPerStore.value,
    dcCapex: L.dcCapex.value,
    dcOpexQ: L.dcOpexQ.value,
    dcCapacityStores: L.dcCapacityStores.value,
    awareness: {
      initial: ind.awareness.initial.value,
      decayPerQ: ind.awareness.decayPerQ.value,
      maxGainPerQ: ind.awareness.maxGainPerQ.value,
      saturationSpendQ: ind.awareness.saturationSpendQ.value,
      effectMin: ind.awareness.effectMin.value,
      effectMax: ind.awareness.effectMax.value,
    },
    npsSensitivity: ind.nps.sensitivity.value,
    online: {
      shareParam: ind.online.shareParam.value,
      clickCollectUplift: ind.online.clickCollectUplift.value,
      marketplaceUplift: ind.online.marketplaceUplift.value,
      baseRevenueQ: ind.online.baseRevenueQ.value,
      marginDeltaPct: ind.online.marginDeltaPct.value,
    },
    b2b: {
      revenuePerStoreQ: ind.b2b.revenuePerStoreQ.value,
      rampQuarters: Math.max(1, ind.b2b.rampQuarters.value),
      marginDeltaPct: ind.b2b.marginDeltaPct.value,
    },
    margin: {
      baseGmPct: ind.margin.baseGmPct.value,
      priceCutGmSensitivity: ind.margin.priceCutGmSensitivity.value,
      maxPrivateLabelPct: ind.margin.maxPrivateLabelPct.value,
    },
    competitivenessMin: ind.model.competitivenessMin.value,
    competitivenessMax: ind.model.competitivenessMax.value,
    pressureWeights: ind.model.pressureWeights.value,
    maxCompetitorPressure: ind.model.maxCompetitorPressure.value,
    macroSensitivity: {
      consumerConfidence: ind.model.macroSensitivity.consumerConfidence.value,
      interestRate: ind.model.macroSensitivity.interestRate.value,
    },
    macroBaseline: {
      consumerConfidence: country.macro.consumerConfidence.value,
      interestRatePct: country.macro.interestRatePct.value,
    },
    managementLoad: {
      perStoreOpening: ind.model.managementLoad.perStoreOpening.value,
      perActiveMove: ind.model.managementLoad.perActiveMove.value,
      entryBase: ind.model.managementLoad.entryBase.value,
    },
    strainPenaltyPctPerTenth: ind.model.strainPenaltyPctPerTenth.value,
    bandwidth: Math.max(1e-9, co.management.bandwidth.value),
    capexCapacityQ: Math.max(1e-9, co.management.capexCapacityQ.value * fx),
    homeCapexClaimQ,
    homeManagementLoad,
    homeRevenueQ: (co.financials.revenueAnnual.value * fx) / 4,
    homeEbitQ: (co.financials.ebitAnnual.value * fx) / 4,
    homeGmPct: co.financials.grossMarginPct.value,
    fx,
    debtCapacity: co.financials.debtCapacity.value * fx,
  };
}

/** Entry mode of the state, or undefined when the id is not in the pack (custom). */
export function entryModeOf(state: WorldState, ctx: GameContext): EntryModeDef | undefined {
  return ctx.industry.entryModes.find((m) => m.id === state.company.strategy.entryMode);
}

export function positioningOf(state: WorldState, ctx: GameContext): PositioningPreset | undefined {
  return ctx.industry.positioningPresets.find((p) => p.id === state.company.strategy.positioning);
}

export function cityOf(cityId: string, ctx: GameContext): CityDef | undefined {
  return ctx.country.cities.find((c) => c.id === cityId);
}

/** 1.0 = national average when the city is unknown. */
export function rentIndexOf(cityId: string, ctx: GameContext): number {
  return cityOf(cityId, ctx)?.rentIndex.value ?? 1;
}
