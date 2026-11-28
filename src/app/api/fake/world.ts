// Fake World State 0, briefing, entry options and the year-1 preview.
// Everything is derived from the packs it is given, so a different fake pack still renders.
import { DEFAULTS } from "../../../engine/config";
import type {
  ActorDef,
  ActorState,
  Assumption,
  Briefing,
  EntryDecision,
  EntryOptions,
  GameContext,
  GameTree,
  LeverAction,
  Move,
  TreeNode,
  WorldState,
} from "../../../engine/types";
import { money, quarterLabel } from "../../lib/format";
import { marketLeader } from "../../lib/market";
import type { EntryPreview, EntryPreviewQuarter } from "../types";

function toActorState(def: ActorDef, kpis: Record<string, number> = {}): ActorState {
  const resources: Record<string, number> = {};
  for (const [k, v] of Object.entries(def.resources)) resources[k] = v.value;
  const state: ActorState = {
    id: def.id,
    name: def.name,
    type: def.type,
    group: def.group,
    visibility: def.visibility,
    posture: def.posture,
    resources,
    kpis,
    memo: "",
    lastActions: [],
    incentives: def.incentives.value,
  };
  if (def.kind) state.kind = def.kind;
  if (def.initialRelationship !== undefined) state.relationship = def.initialRelationship;
  return state;
}

export function entryDefaultsAsAssumptions(ctx: GameContext): Assumption[] {
  const d = ctx.company.entryDefaults;
  const mk = (
    id: string,
    category: string,
    text: string,
    fact: { confidence: Assumption["confidence"]; provenance: Assumption["provenance"] },
    value?: number,
    affects?: string[],
  ): Assumption => {
    const a: Assumption = {
      id,
      text,
      confidence: fact.confidence,
      provenance: fact.provenance,
      owner: "default",
      editable: true,
      category,
      createdRound: 0,
    };
    if (value !== undefined) a.value = value;
    if (affects) a.affects = affects;
    return a;
  };
  return [
    mk("as-supply-chain", "supply_chain", d.supplyChain.value, d.supplyChain, undefined, ["company.operating.logisticsCapacityStores"]),
    mk("as-brand", "brand", d.brand.value, d.brand),
    mk("as-staffing", "staffing", d.staffing.value, d.staffing, undefined, ["company.operating.wageMult"]),
    mk("as-marketing", "marketing", "Marketing spend, % of revenue", d.marketingPctOfRevenue, d.marketingPctOfRevenue.value, ["company.operating.marketingQ"]),
    mk("as-assortment", "assortment", "Home-market assortment carried over, % overlap", d.assortmentOverlapPct, d.assortmentOverlapPct.value),
    mk("as-management", "management", d.management.value, d.management, undefined, ["company.operating.managementLoad"]),
  ];
}

export function buildWorldState0(ctx: GameContext, gameId: string, seed: number | string, strategicQuestion: string): WorldState {
  const { company, country, industry } = ctx;
  const startQuarter = DEFAULTS.startQuarter;
  const season = industry.seasonCalendar.find((s) => s.quarter === startQuarter) ?? industry.seasonCalendar[0];
  const shares: Record<string, number> = {};
  let covered = 0;
  const actors: Record<string, ActorState> = {};
  for (const c of industry.competitors) {
    shares[c.id] = c.marketSharePct.value;
    covered += c.marketSharePct.value;
    actors[c.id] = toActorState(c, {
      stores: c.stores.value,
      priceIndex: c.priceIndex.value,
      revenueQ: c.revenueAnnual.value / 4,
      aggressiveness: c.aggressiveness.value,
      overlap: c.overlap.value,
    });
  }
  shares[company.meta.id] = 0;
  shares.others = Math.max(0, 100 - covered);
  for (const def of [...industry.customerSegments, ...industry.partnerTypes, ...industry.otherActors, ...country.stakeholders, ...company.stakeholders]) {
    actors[def.id] = toActorState(def);
  }
  const homeLoad = company.internalPriorities.reduce((sum, p) => sum + p.managementLoad.value, 0);
  const leader = marketLeader(industry.competitors);

  return {
    meta: {
      gameId,
      round: 0,
      quarterLabel: quarterLabel(DEFAULTS.startYear, startQuarter, 0),
      phase: "BRIEFING",
      seed,
      strategicQuestion,
      companyId: company.meta.id,
      countryCode: country.countryCode,
      industryId: industry.industryId,
      startYear: DEFAULTS.startYear,
      startQuarter,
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
        cash: company.entryDefaults.entryBudget.value,
        capexThisQ: 0,
        capexCommitted: 0,
        marketSharePct: 0,
        awareness: industry.awareness.initial.value,
        priceIndex: 1,
        staff: 0,
        nps: industry.nps.initial.value,
        homeMarketStrain: homeLoad / company.management.bandwidth.value,
      },
      homeKpis: {
        revenueQ: company.financials.revenueAnnual.value / 4,
        ebitQ: company.financials.ebitAnnual.value / 4,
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
        managementLoad: homeLoad,
      },
      footprint: [],
      pipeline: [],
      strategy: { entryMode: "", positioning: "", channels: [], activeMoves: [] },
      commitments: [],
      assumptions: entryDefaultsAsAssumptions(ctx),
    },
    market: {
      sizeQ: industry.market.sizeAnnual.value / 4,
      growthPctYoY: industry.market.growthPctYoY.value,
      priceLevelIndex: industry.market.priceLevelIndex.value,
      seasonFactor: season.seasonFactor.value,
      shares,
    },
    actors,
    environment: {
      macro: {
        consumerConfidence: country.macro.consumerConfidence.value,
        interestRatePct: country.macro.interestRatePct.value,
        inflationPct: country.macro.inflationPct.value,
        fxVsHome: 1,
      },
      regulatory: { flags: [] },
      season: season.seasonId,
      media: { sentiment: country.media.baselineSentiment?.value ?? 0, topStories: [] },
    },
    opportunities: [],
    tripwires: leader
      ? [
          {
            id: "tw-leader-price",
            signal: `${leader.name} price index on the comparable basket`,
            source: "Monthly store price checks",
            threshold: "below 0.94",
            frequency: "monthly",
            revisitDecision: "Positioning & pricing",
            status: "ok",
            condition: { path: `actors.${leader.id}.kpis.priceIndex`, op: "<", value: 0.94 },
          },
          {
            id: "tw-cash",
            signal: "Entry cash remaining",
            source: "Management accounts",
            threshold: "below 25% of the envelope",
            frequency: "quarterly",
            revisitDecision: "Budget & pace",
            status: "ok",
          },
        ]
      : [],
    eventLog: [],
    memory: { summary: "", lastRounds: [] },
    causalTimeline: [],
    mechanisms: [],
    nextActions: [],
    temporaryEffects: [],
  };
}

export function buildRootTree(state: WorldState): GameTree {
  const root: TreeNode = {
    id: "n-root",
    parentId: null,
    round: 0,
    kind: "root",
    state,
    pathPlausibility: 1,
    pathEstimatedLikelihood: 1,
    createdAt: "round-0",
    childIds: [],
    label: "World State 0",
  };
  return { gameId: state.meta.gameId, nodes: { [root.id]: root }, rootId: root.id, currentId: root.id };
}

export function buildBriefing(ctx: GameContext): Briefing {
  const { company, country, industry } = ctx;
  const cur = industry.currency;
  const leader = marketLeader(industry.competitors);
  const stores = company.homeMarkets.reduce((sum, m) => sum + m.stores.value, 0);
  const peaks = industry.seasonCalendar.filter((s) => s.isPeak).map((s) => s.label.toLowerCase());
  return {
    headline: `${country.name} is a concentrated, slow-growing market where a new chain is tested on awareness before price.`,
    narrative:
      `${company.identity.name} would enter a ${money(industry.market.sizeAnnual.value, cur)} market growing ${industry.market.growthPctYoY.value}% a year. ` +
      `${industry.market.concentration.value}; ${leader ? `${leader.name} leads with ${leader.stores.value} stores and has matched entrant prices before` : "no clear leader"}. ` +
      `Demand peaks in ${peaks.join(" and ")}, so the opening quarter matters. ` +
      `Earlier entrants show the same pattern: a price response within a quarter, and sales held back by weak local awareness rather than by price. ` +
      `The company brings private label and its own e-commerce, but a small management team and a distribution centre close to capacity.`,
    sections: [
      {
        id: "market",
        title: "Market at a glance",
        bullets: [
          `${money(industry.market.sizeAnnual.value, cur)} a year, growing ${industry.market.growthPctYoY.value}%`,
          industry.market.concentration.value,
          `Online is ${industry.market.onlineSharePct.value}% of sales`,
        ],
      },
      {
        id: "entrants",
        title: "What earlier entrants teach",
        bullets: country.analogies.flatMap((a) => a.lessons.value.slice(0, 1)),
      },
    ],
    keyUncertainties: [
      `How fast ${leader?.name ?? "the leader"} matches prices, and on how many lines`,
      "Whether awareness can be built inside the first two seasonal peaks",
      "Landlord terms for a tenant with no local trading history",
      `Whether the home rollout and ${country.name} can share ${company.identity.name}'s management team`,
      "Access to branded tyre and battery supply at entrant volumes",
    ],
    companyFit: {
      strengths: company.capabilities.map((c) => c.value),
      constraints: company.constraints.map((c) => c.value),
    },
    // Not in the schema as a field; the UI labels the narrative INFERRED (written by the Briefing agent).
  };
}

export function buildEntryOptions(ctx: GameContext): EntryOptions {
  const { company, industry } = ctx;
  const cur = industry.currency;
  const budget = company.entryDefaults.entryBudget.value;
  const assume = (id: string, text: string): Assumption => ({
    id,
    text,
    confidence: "assumption",
    provenance: "assumption",
    owner: "default",
    createdRound: 0,
  });

  const decisions: EntryDecision[] = [
    {
      id: "entry_mode",
      label: "Entry mode",
      description: "How the company gets its first presence in the market.",
      required: true,
      allowCustom: true,
      multi: false,
      options: industry.entryModes.map((m) => ({
        id: m.id,
        label: m.label,
        description: m.description,
        actions: [{ lever: "partnership" as const, action: "set_entry_mode", params: { mode: m.id }, timing: "now" as const }],
        ...(m.upfrontCost
          ? { assumptions: [assume(`as-mode-${m.id}`, `Upfront cost of ${money(m.upfrontCost.value, cur)} (${m.upfrontCost.confidence})`)] }
          : {}),
      })),
    },
    {
      id: "footprint",
      label: "Initial footprint & locations",
      description: "How many stores in year 1, and in which cities.",
      required: true,
      allowCustom: true,
      multi: false,
      options: [
        { id: "pilot", label: "Pilot", description: "3 stores in one city to test demand before committing.", n: 3 },
        { id: "cluster", label: "Regional cluster", description: "6 stores in one region; shared marketing and deliveries.", n: 6 },
        { id: "national", label: "National rollout", description: "12 stores across the main cities in year 1.", n: 12 },
      ].map((o) => ({
        id: o.id,
        label: o.label,
        description: o.description,
        actions: [{ lever: "capacity" as const, action: "open_stores", params: { n: o.n }, timing: "now" as const }],
      })),
    },
    {
      id: "positioning",
      label: "Positioning & pricing",
      description: "Price index against the market leader (leader = 1.00).",
      required: true,
      allowCustom: true,
      multi: false,
      options: industry.positioningPresets.map((p) => ({
        id: p.id,
        label: p.label,
        description: p.description,
        actions: [{ lever: "price" as const, action: "set_index", params: { priceIndex: p.priceIndex.value, positioning: p.id }, timing: "now" as const }],
      })),
    },
    {
      id: "channels",
      label: "Channel mix",
      description: "Which channels open with the entry. Combine as needed.",
      required: true,
      allowCustom: true,
      multi: true,
      options: [
        { id: "stores", label: "Stores", description: "Physical stores in the standard format." },
        { id: "ecommerce", label: "E-commerce", description: "Local web shop served from the nearest DC." },
        { id: "click_collect", label: "Click & collect", description: "Order online, pick up in store the same day." },
        { id: "b2b", label: "B2B (workshops)", description: "Trade accounts and delivery for independent workshops." },
      ].map((o) => ({
        id: o.id,
        label: o.label,
        description: o.description,
        actions: [{ lever: "channel" as const, action: "enable", params: { channel: o.id }, timing: "now" as const }],
      })),
    },
    {
      id: "budget_pace",
      label: "Budget & pace",
      description: "Year-1 capex envelope and how fast stores open.",
      required: true,
      allowCustom: true,
      multi: false,
      options: [
        { id: "cautious", label: "Cautious", description: `${money(budget * 0.5, cur)} envelope, one opening per quarter.`, mult: 0.5, pace: 1 },
        { id: "planned", label: "Planned", description: `${money(budget, cur)} envelope, two openings per quarter.`, mult: 1, pace: 2 },
        { id: "accelerated", label: "Accelerated", description: `${money(budget * 1.75, cur)} envelope, four openings per quarter.`, mult: 1.75, pace: 4 },
      ].map((o) => ({
        id: o.id,
        label: o.label,
        description: o.description,
        actions: [
          { lever: "finance", action: "set_budget", params: { capexEnvelope: Math.round(budget * o.mult) }, timing: "now" },
          { lever: "timing", action: "set_pace", params: { storesPerQuarter: o.pace }, timing: "now" },
        ] satisfies LeverAction[] as LeverAction[],
      })),
    },
  ];
  return { decisions, defaults: entryDefaultsAsAssumptions(ctx) };
}

function numParam(move: Move, lever: string, action: string, key: string): number | undefined {
  for (const a of move.actions) {
    if (a.lever === lever && a.action === action) {
      const v = a.params[key];
      if (typeof v === "number") return v;
    }
  }
  return undefined;
}

function strParams(move: Move, lever: string, action: string, key: string): string[] {
  const out: string[] = [];
  for (const a of move.actions) {
    if (a.lever === lever && a.action === action) {
      const v = a.params[key];
      if (typeof v === "string") out.push(v);
      else if (Array.isArray(v)) out.push(...v);
    }
  }
  return out;
}

/**
 * TODO(wire to the engine): simplified stand-in. The real preview is
 * `applyMove(state, move, ctx, { applyEffects })`, then four times
 * `advanceQuarter → expireTemporaryEffects → runScheduledActions`, with no actor reactions.
 */
export function previewEntry(state: WorldState, move: Move, ctx: GameContext): EntryPreview {
  const { company, industry } = ctx;
  const cur = industry.currency;
  const L = industry.levers;
  const modeId = strParams(move, "partnership", "set_entry_mode", "mode")[0];
  const mode = industry.entryModes.find((m) => m.id === modeId);
  const nStores = numParam(move, "capacity", "open_stores", "n") ?? 0;
  const priceIndex = numParam(move, "price", "set_index", "priceIndex") ?? 1;
  const positioning = industry.positioningPresets.find((p) => Math.abs(p.priceIndex.value - priceIndex) < 0.001);
  const channels = strParams(move, "channel", "enable", "channel");
  const envelope = numParam(move, "finance", "set_budget", "capexEnvelope");
  const pace = numParam(move, "timing", "set_pace", "storesPerQuarter") ?? 2;
  const marketingPct = Number(move.assumptions?.find((a) => a.id === "as-marketing")?.value ?? company.entryDefaults.marketingPctOfRevenue.value);

  const capexMult = mode?.capexMult.value ?? 1;
  const lead = Math.max(1, Math.round(mode?.leadTimeQ.value ?? L.openingLeadTimeQ.value));
  const revShare = (mode?.revenueSharePct.value ?? 100) / 100;
  const acquired = mode?.storesAcquired?.value ?? 0;
  const upfront = mode?.upfrontCost?.value ?? 0;
  const gmPct = industry.margin.baseGmPct.value + (mode?.gmDeltaPct.value ?? 0) + (positioning?.gmDeltaPct.value ?? 0);
  const priceEffect = Math.pow(1 / priceIndex, L.priceElasticity.value);
  const hasStores = channels.length === 0 || channels.includes("stores");
  const hasOnline = channels.includes("ecommerce") || channels.includes("click_collect");
  const ramp = L.rampCurve.value;

  // Cash starts from the company's cash stock. The envelope is a budget line, used only for the over-envelope warning.
  const cashStart = state.company.kpis.cash;
  let cash = cashStart;
  let awareness = industry.awareness.initial.value;
  let toOpen = hasStores ? nStores : 0;
  /** Opening quarter index (0-based) per store. */
  const openedAt: number[] = Array.from({ length: hasStores ? acquired : 0 }, () => lead - 1);
  const quarters: EntryPreviewQuarter[] = [];
  let capexYear1 = 0;
  let peakLoad = state.company.operating.managementLoad + (mode?.managementLoad.value ?? industry.model.managementLoad.entryBase.value);

  for (let q = 0; q < 4; q++) {
    const calendarQ = ((state.meta.startQuarter - 1 + state.meta.round + q) % 4) + 1;
    const season = industry.seasonCalendar.find((s) => s.quarter === calendarQ)?.seasonFactor.value ?? 1;
    // Stores decided now open `lead` quarters later; capex is paid while they are built.
    let opening = 0;
    if (q >= lead - 1 && toOpen > 0) {
      opening = Math.min(pace, toOpen);
      toOpen -= opening;
      for (let i = 0; i < opening; i++) openedAt.push(q);
    }
    let capex = opening * L.capexPerStore.value * capexMult;
    if (q === 0) capex += upfront;
    capexYear1 += capex;

    const open = openedAt.filter((at) => at <= q);
    const awarenessEffect = industry.awareness.effectMin.value + (industry.awareness.effectMax.value - industry.awareness.effectMin.value) * awareness;
    const storeRevenue = open.reduce((sum, at) => sum + (ramp[Math.min(q - at, ramp.length - 1)] ?? 1), 0) * L.matureRevenuePerStoreQ.value * season * priceEffect * awarenessEffect * revShare;
    const online = hasOnline
      ? (industry.online.baseRevenueQ.value * (q + 1) * 0.5 + storeRevenue * industry.online.shareParam.value) *
        (channels.includes("click_collect") ? industry.online.clickCollectUplift.value : 1)
      : 0;
    const b2b = channels.includes("b2b") ? open.length * industry.b2b.revenuePerStoreQ.value * Math.min(1, (q + 1) / industry.b2b.rampQuarters.value) : 0;
    const revenue = storeRevenue + online + b2b;
    const marketing = Math.max(revenue * (marketingPct / 100), nStores > 0 || hasOnline ? 150_000 : 0);
    const staff = open.length * L.staffPerStore.value + L.hqStaff.value;
    const opex = open.length * L.opexPerStoreQ.value + L.countryHqFixedCostQ.value + staff * L.staffCostPerHeadQ.value + marketing;
    const ebit = revenue * (gmPct / 100) - opex;
    cash += ebit - capex;
    awareness = Math.min(1, awareness * (1 - industry.awareness.decayPerQ.value) + industry.awareness.maxGainPerQ.value * (1 - Math.exp(-marketing / industry.awareness.saturationSpendQ.value)));
    peakLoad = Math.max(peakLoad, state.company.operating.managementLoad + (mode?.managementLoad.value ?? 0.25) + opening * industry.model.managementLoad.perStoreOpening.value);

    quarters.push({
      quarterLabel: quarterLabel(state.meta.startYear, state.meta.startQuarter, state.meta.round + q),
      storesOpen: open.length,
      storesOpening: opening,
      capex,
      revenue,
      ebit,
      cashEnd: cash,
    });
  }

  const strain = peakLoad / company.management.bandwidth.value;
  const cashLow = Math.min(...quarters.map((x) => x.cashEnd));
  const storesEnd = quarters[3].storesOpen;
  const warnings: string[] = [];
  if (envelope !== undefined && capexYear1 > envelope) {
    warnings.push(`Year-1 capex of ${money(capexYear1, cur)} exceeds the ${money(envelope, cur)} envelope by ${money(capexYear1 - envelope, cur)}.`);
  }
  if (cashLow < 0) warnings.push(`Entry cash turns negative (low point ${money(cashLow, cur)}); assumes extra financing is secured.`);
  if (envelope !== undefined && envelope > company.financials.cash.value * 0.5) {
    warnings.push(`The envelope uses ${Math.round((envelope / company.financials.cash.value) * 100)}% of group cash (${money(company.financials.cash.value, cur)}).`);
  }
  if (storesEnd > company.logistics.spareCapacityStores.value) {
    warnings.push(`${storesEnd} stores exceed the spare DC capacity of ${company.logistics.spareCapacityStores.value}; a local DC or carrier is needed.`);
  }
  if (toOpen > 0) warnings.push(`${toOpen} of ${nStores} planned stores do not open in year 1 at this pace and lead time.`);
  if (strain > 1) warnings.push(`Management load peaks at ${strain.toFixed(2)} of bandwidth; the home rollout would slip.`);
  if (modeId && !hasStores && nStores > 0) warnings.push("Stores are not in the channel mix, so the footprint decision has no effect yet.");

  return {
    quarters,
    totals: {
      capexYear1,
      ...(envelope !== undefined ? { capexEnvelope: envelope } : {}),
      cashStart,
      cashEndYear1: quarters[3].cashEnd,
      cashLow,
      storesEndYear1: storesEnd,
      revenueYear1: quarters.reduce((s, x) => s + x.revenue, 0),
      ebitYear1: quarters.reduce((s, x) => s + x.ebit, 0),
      peakHomeMarketStrain: strain,
    },
    warnings,
    assumptions: [
      {
        id: "as-preview-no-reactions",
        text: "No competitor, landlord or supplier reactions are included; they arrive in round 1.",
        confidence: "assumption",
        provenance: "assumption",
        owner: "model",
      },
      {
        id: "as-preview-lead",
        text: `Stores open ${lead} quarter${lead === 1 ? "" : "s"} after the decision; ramp-up follows the pack's curve.`,
        confidence: L.openingLeadTimeQ.confidence,
        provenance: L.openingLeadTimeQ.provenance,
        owner: "model",
      },
    ],
  };
}
