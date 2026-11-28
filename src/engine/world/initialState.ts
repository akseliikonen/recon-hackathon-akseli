// World State 0 = the company's current reality (company DB + country DB + industry pack). (U1)
//
// Seeds every value from the packs' facts. Derived KPIs that need formulas (revenue, EBIT,
// share, ...) start at their pre-entry values (0) and are recomputed later by the state model.
import { DEFAULTS } from "../config";
import type {
  ActorDef,
  ActorState,
  Assumption,
  CompanyProfile,
  Evidence,
  Fact,
  GameContext,
  PackMeta,
  WorldState,
} from "../types";
import { eventTimestamp, quarterLabel, seasonFor } from "./calendar";
import { FORBIDDEN_SEGMENTS } from "./paths";

/** Game-currency units per 1 unit of the company currency (1 if same / unknown). */
export function companyFx(ctx: GameContext): number {
  const game = ctx.industry.currency;
  if (ctx.company.currency === game) return 1;
  return ctx.company.fxRates?.[game] ?? 1;
}

function actorFromDef(def: ActorDef): ActorState {
  const kpis: Record<string, number> = {};
  for (const [k, f] of Object.entries(def.kpis ?? {})) kpis[k] = f.value;
  const d = def as ActorDef & Record<string, unknown>;
  const num = (key: string) => {
    const f = d[key] as Fact<unknown> | undefined;
    return f && typeof f.value === "number" ? f.value : undefined;
  };
  // Type-specific facts become actor KPIs (competitor, customer segment, partner defs).
  for (const key of ["stores", "priceIndex", "aggressiveness", "overlap", "marketSharePct", "openingsPerYear", "demandSharePct", "priceSensitivity", "switchingPropensity", "leverage", "dependency"]) {
    const v = num(key);
    if (v !== undefined && kpis[key] === undefined) kpis[key] = v;
  }
  const rev = num("revenueAnnual");
  if (rev !== undefined && kpis.revenueQ === undefined) kpis.revenueQ = rev / 4;

  const resources: Record<string, number> = {};
  for (const [k, f] of Object.entries(def.resources)) resources[k] = f.value;

  return {
    id: def.id,
    name: def.name,
    type: def.type,
    ...(def.kind !== undefined ? { kind: def.kind } : {}),
    group: def.group,
    visibility: def.visibility,
    posture: def.posture,
    resources,
    kpis,
    memo: "",
    lastActions: [],
    ...(def.initialRelationship !== undefined ? { relationship: def.initialRelationship } : {}),
    incentives: structuredClone(def.incentives.value),
  };
}

const ENTRY_DEFAULT_META: Record<keyof CompanyProfile["entryDefaults"], { label: string; category: string; affects?: string[]; money?: boolean }> = {
  supplyChain: { label: "Supply chain", category: "supply_chain", affects: ["company.operating.logisticsCapacityStores"] },
  brand: { label: "Brand", category: "brand" },
  staffing: { label: "Staffing", category: "staffing" },
  marketingPctOfRevenue: { label: "Marketing, % of revenue", category: "marketing", affects: ["company.operating.marketingQ"] },
  assortmentOverlapPct: { label: "Assortment overlap with home market, %", category: "assortment" },
  management: { label: "Management", category: "management", affects: ["company.operating.managementLoad"] },
  // "budget", not "financing": the entry envelope is not extra financing (U7 rule 6).
  entryBudget: { label: "Entry budget (year 1 capex envelope)", category: "budget", affects: ["company.kpis.cash"], money: true },
};

function entryAssumptions(ctx: GameContext, fx: number): Assumption[] {
  const out: Assumption[] = [];
  for (const [key, meta] of Object.entries(ENTRY_DEFAULT_META) as [keyof CompanyProfile["entryDefaults"], (typeof ENTRY_DEFAULT_META)[keyof CompanyProfile["entryDefaults"]]][]) {
    const f = ctx.company.entryDefaults[key] as Fact<string | number>;
    const value = meta.money && typeof f.value === "number" ? f.value * fx : f.value;
    out.push({
      id: `as-${key}`,
      text: `${meta.label}: ${typeof value === "number" ? value.toLocaleString("en-US") : value}`,
      value,
      confidence: f.confidence,
      provenance: f.provenance,
      owner: "player",
      editable: true,
      category: meta.category,
      ...(meta.affects ? { affects: meta.affects } : {}),
      createdRound: 0,
    });
  }
  return out;
}

function packEvidence(meta: PackMeta): Evidence {
  return { kind: "data", ref: meta.id, confidence: meta.label === "curated" ? "estimate" : "placeholder", note: `pack v${meta.version} (${meta.label})` };
}

/** Interface contract: World State 0 from the resolved packs. Deterministic in (ctx, seed, question). */
export function buildInitialState(ctx: GameContext, seed: number | string, strategicQuestion?: string): WorldState {
  const { company, country, industry } = ctx;
  const fx = companyFx(ctx);
  const anchor = { startYear: DEFAULTS.startYear, startQuarter: DEFAULTS.startQuarter };
  const season = seasonFor(industry, anchor, 0);
  const entryMode = industry.entryModes[0];
  const positioning = [...industry.positioningPresets].sort((a, b) => Math.abs(a.priceIndex.value - 1) - Math.abs(b.priceIndex.value - 1))[0];
  const companyId = company.meta.id;

  const actors: Record<string, ActorState> = {};
  const defs: ActorDef[] = [
    ...industry.competitors,
    ...industry.customerSegments,
    ...industry.partnerTypes,
    ...industry.otherActors,
    ...country.stakeholders,
    ...company.stakeholders,
  ];
  // Ids that could shadow Object.prototype members ("__proto__", "toString", ...) are skipped.
  for (const d of defs) {
    if (FORBIDDEN_SEGMENTS.has(d.id) || d.id.includes(".") || Object.hasOwn(actors, d.id) || d.id === companyId) continue;
    actors[d.id] = actorFromDef(d);
  }

  const shares: Record<string, number> = {};
  for (const c of industry.competitors) if (Object.hasOwn(actors, c.id)) shares[c.id] = c.marketSharePct.value;
  shares[companyId] = 0;
  const taken = Object.values(shares).reduce((s, x) => s + x, 0);
  shares.others = Math.max(0, 100 - taken);

  const bandwidth = company.management.bandwidth.value || 1;
  const homeLoad = company.internalPriorities.reduce((s, p) => s + p.managementLoad.value, 0);

  const question = strategicQuestion?.trim() || company.defaultStrategicQuestion || `How should ${company.identity.name} enter ${country.name}?`;

  const state: WorldState = {
    meta: {
      gameId: `game-${companyId}-${country.countryCode}-${industry.industryId}-${seed}`,
      round: 0,
      quarterLabel: quarterLabel(anchor, 0),
      phase: "BRIEFING",
      seed,
      strategicQuestion: question,
      companyId,
      countryCode: country.countryCode,
      industryId: industry.industryId,
      startYear: anchor.startYear,
      startQuarter: anchor.startQuarter,
    },
    company: {
      kpis: {
        storesOpen: 0,
        storesPipeline: 0,
        revenueQ: 0,
        onlineRevenueQ: 0,
        b2bRevenueQ: 0,
        grossMarginPct: industry.margin.baseGmPct.value,
        opexQ: 0,
        ebitQ: 0,
        cash: company.entryDefaults.entryBudget.value * fx,
        capexThisQ: 0,
        capexCommitted: 0,
        marketSharePct: 0,
        awareness: industry.awareness.initial.value,
        priceIndex: positioning.priceIndex.value,
        staff: 0,
        nps: industry.nps.initial.value,
        homeMarketStrain: homeLoad / bandwidth,
      },
      homeKpis: {
        revenueQ: (company.financials.revenueAnnual.value / 4) * fx,
        ebitQ: (company.financials.ebitAnnual.value / 4) * fx,
        rolloutPace: 1,
        strainPenaltyPct: 0,
      },
      operating: {
        marketingQ: 0,
        financingQ: 0,
        acquisitionsQ: 0,
        extraCostsQ: 0,
        demandMult: 1,
        costMult: 1,
        wageMult: 1,
        termsSqueezePct: 0,
        privateLabelPct: 0,
        serviceLevel: 1,
        logisticsCapacityStores: company.logistics.spareCapacityStores.value,
        managementLoad: 0,
      },
      footprint: [],
      pipeline: [],
      strategy: {
        entryMode: entryMode.id,
        positioning: positioning.id,
        channels: entryMode.defaultChannels ? [...entryMode.defaultChannels] : ["stores"],
        activeMoves: [],
      },
      commitments: [],
      assumptions: entryAssumptions(ctx, fx),
    },
    market: {
      sizeQ: industry.market.sizeAnnual.value / 4,
      growthPctYoY: industry.market.growthPctYoY.value,
      priceLevelIndex: industry.market.priceLevelIndex.value,
      seasonFactor: season?.seasonFactor.value ?? 1,
      shares,
    },
    actors,
    environment: {
      macro: {
        consumerConfidence: country.macro.consumerConfidence.value,
        interestRatePct: country.macro.interestRatePct.value,
        inflationPct: country.macro.inflationPct.value,
        fxVsHome: fx,
      },
      regulatory: { flags: [] },
      season: season?.seasonId ?? "normal",
      media: { sentiment: country.media.baselineSentiment?.value ?? 0, topStories: [] },
    },
    opportunities: [],
    tripwires: [],
    eventLog: [],
    memory: {
      summary: `World State 0: ${company.identity.name} is considering entry into ${country.name} (${industry.name}). Strategic question: ${question}`,
      lastRounds: [],
    },
    causalTimeline: [],
    mechanisms: [],
    nextActions: [],
    temporaryEffects: [],
  };

  state.eventLog.push({
    id: "ev-r0-w0-0",
    round: 0,
    wave: 0,
    source: "model",
    type: "derived",
    title: "World State 0",
    description: `Built from company profile ${company.meta.id}, country pack ${country.meta.id} and industry pack ${industry.meta.id}; ${Object.keys(actors).length} stakeholders.`,
    effects: [],
    evidence: [packEvidence(company.meta), packEvidence(country.meta), packEvidence(industry.meta)],
    timestamp: eventTimestamp(anchor, 0),
  });
  return state;
}
