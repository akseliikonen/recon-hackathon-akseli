// PROMPT §2 Phase 1: the five key entry decisions (3–5 presets each, derived from the packs)
// + the defaults as editable assumptions, and `normalizeEntryMove`, which turns the combined
// Entry setup answers into lever actions the state model executes.
//
// Option actions use the state model's lever catalogue (model/levers.ts) wherever one exists:
//   entry mode   → partnership.set_entry_mode {entryMode} (+ partnership.acquire_chain for modes
//                  that take over stores)
//   footprint    → capacity.open_stores {n, city, cities[]}
//   positioning  → price.set_positioning {positioning, priceIndex}
//   channels     → channel.set_channels {channels[]}
// plus three ENTRY DIRECTIVES that have no lever of their own and are resolved by
// `normalizeEntryMove` (they never reach applyMove):
//   finance.set_budget {capexEnvelope}   → assumption "as-entry-capexEnvelope" (+ finance.reallocate_budget
//                                          for the part of the envelope above the entry cash)
//   timing.set_pace {storesPerQuarter}   → open_stores split into batches with staggered leadTimeQ
//   location.select_cities {cities[]}    → stores spread over these cities (UI city picker)
// Legacy UI names from the fake API are accepted: price.set_index, channel.enable.
import type { Assumption, ChannelId, EntryDecision, EntryModeDef, EntryOptions, GameContext, LeverAction, LeverParamValue, Move, WorldState } from "../types";
import { modelInputs } from "../model/params";

export const ENTRY_DIRECTIVES = {
  budget: { lever: "finance", action: "set_budget" },
  pace: { lever: "timing", action: "set_pace" },
  cities: { lever: "location", action: "select_cities" },
} as const;

/** Ids of the editable defaults built by world/initialState.ts (`as-<entryDefaults key>`). */
export const ENTRY_DEFAULT_IDS = [
  "as-supplyChain",
  "as-brand",
  "as-staffing",
  "as-marketingPctOfRevenue",
  "as-assortmentOverlapPct",
  "as-management",
  "as-entryBudget",
] as const;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function fmtMoney(n: number, currency: string): string {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${Math.round((n / 1e6) * 10) / 10}M ${currency}`;
  if (abs >= 1e3) return `${Math.round(n / 1e3)}k ${currency}`;
  return `${Math.round(n)} ${currency}`;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function num(params: Record<string, LeverParamValue>, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = params[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}

function list(params: Record<string, LeverParamValue>, keys: string[]): string[] {
  for (const k of keys) {
    const v = params[k];
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string" && x.trim() !== "");
    if (typeof v === "string" && v.trim() !== "") return v.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

const now = (lever: LeverAction["lever"], action: string, params: Record<string, LeverParamValue>): LeverAction => ({ lever, action, params, timing: "now" });

function packAssumption(id: string, text: string, fact: { confidence: Assumption["confidence"]; provenance: Assumption["provenance"] }, value?: number | string, category?: string): Assumption {
  return {
    id,
    text,
    confidence: fact.confidence,
    provenance: fact.provenance,
    owner: "industry-pack",
    createdRound: 0,
    ...(value !== undefined ? { value } : {}),
    ...(category ? { category } : {}),
  };
}

/** Year-1 entry budget in game currency: the editable default, else the World State 0 cash. */
export function entryBudgetOf(state: WorldState, move?: Move): number {
  const pick = (as: readonly Assumption[] | undefined) => as?.find((a) => a.id === "as-entryBudget" && typeof a.value === "number")?.value as number | undefined;
  return pick(move?.assumptions) ?? pick(state.company.assumptions) ?? Math.max(0, state.company.kpis.cash);
}

/** Country cities, largest population first. */
export function citiesBySize(ctx: GameContext) {
  return [...ctx.country.cities].sort((a, b) => b.population.value - a.population.value);
}

/** City id from an id or a case-insensitive name; undefined if unknown. */
export function resolveCityId(raw: string, ctx: GameContext): string | undefined {
  const k = raw.trim().toLowerCase();
  return ctx.country.cities.find((c) => c.id.toLowerCase() === k || c.name.toLowerCase() === k)?.id;
}

function hasStores(state: WorldState): boolean {
  return state.company.footprint.length > 0 || state.company.pipeline.length > 0;
}

// ---------------------------------------------------------------------------
// entryOptions
// ---------------------------------------------------------------------------

function entryModeDecision(ctx: GameContext): EntryDecision {
  const cur = ctx.industry.currency;
  return {
    id: "entry_mode",
    label: "Entry mode",
    description: "How the company gets its first presence in the market.",
    required: true,
    allowCustom: true,
    multi: false,
    options: ctx.industry.entryModes.slice(0, 5).map((m) => {
      const actions: LeverAction[] = [now("partnership", "set_entry_mode", { entryMode: m.id })];
      const assumptions: Assumption[] = [
        packAssumption(`as-mode-${m.id}-capex`, `Store capex × ${m.capexMult.value} under this mode`, m.capexMult, m.capexMult.value, "entry_mode"),
        packAssumption(`as-mode-${m.id}-lead`, `First stores open after ${m.leadTimeQ.value} quarter(s)`, m.leadTimeQ, m.leadTimeQ.value, "entry_mode"),
        packAssumption(`as-mode-${m.id}-revshare`, `${m.revenueSharePct.value}% of store revenue stays with the company`, m.revenueSharePct, m.revenueSharePct.value, "entry_mode"),
      ];
      if (m.storesAcquired) {
        actions.push(now("partnership", "acquire_chain", {}));
        assumptions.push(
          packAssumption(
            `as-mode-${m.id}-deal`,
            `Takes over ${m.storesAcquired.value} stores${m.upfrontCost ? ` for ${fmtMoney(m.upfrontCost.value, cur)}` : ""}; they open already ramped up after the deal lead time`,
            m.storesAcquired,
            m.storesAcquired.value,
            "entry_mode",
          ),
        );
      } else if (m.upfrontCost) {
        assumptions.push(
          packAssumption(
            `as-mode-${m.id}-upfront`,
            `Upfront cost of ${fmtMoney(m.upfrontCost.value, cur)} (not yet booked by the state model)`,
            m.upfrontCost,
            m.upfrontCost.value,
            "entry_mode",
          ),
        );
      }
      return { id: m.id, label: m.label, description: m.description, actions, assumptions };
    }),
  };
}

/** Year-1 store counts for the footprint presets, scaled to what the entry budget affords. */
export function footprintSizes(state: WorldState, ctx: GameContext): { pilot: number; cluster: number; national: number } {
  const afford = Math.max(1, Math.floor(entryBudgetOf(state) / Math.max(1, modelInputs(ctx).capexPerStore)));
  const pilot = clamp(Math.round(afford * 0.35), 1, 3);
  const cluster = Math.max(pilot + 2, Math.round(afford * 0.8));
  const national = Math.max(cluster + 3, Math.round(afford * 1.8));
  return { pilot, cluster, national };
}

function footprintDecision(state: WorldState, ctx: GameContext): EntryDecision {
  const cities = citiesBySize(ctx);
  const sizes = footprintSizes(state, ctx);
  const top = cities[0];
  const region = cities.filter((c) => c.region === top.region);
  const cluster = region.length >= 2 ? region.slice(0, 4) : cities.slice(0, 2);
  const national = cities.slice(0, Math.min(5, cities.length));
  const names = (cs: typeof cities) => cs.map((c) => c.name).join(", ");
  const opt = (id: string, label: string, description: string, n: number, cs: typeof cities) => ({
    id,
    label,
    description,
    actions: [now("capacity", "open_stores", { n, city: cs[0].id, cities: cs.map((c) => c.id) })],
  });
  return {
    id: "footprint",
    label: "Initial footprint & locations",
    description: "How many stores in year 1 (including any acquired ones), and in which cities.",
    required: true,
    allowCustom: true,
    multi: false,
    options: [
      opt("pilot", "Pilot", `${sizes.pilot} store${sizes.pilot === 1 ? "" : "s"} in ${top.name} to test demand before committing.`, sizes.pilot, [top]),
      opt("cluster", "Regional cluster", `${sizes.cluster} stores in ${names(cluster)}; shared marketing and deliveries.`, sizes.cluster, cluster),
      opt("national", "National rollout", `${sizes.national} stores across ${names(national)} in year 1.`, sizes.national, national),
    ],
  };
}

function positioningDecision(ctx: GameContext): EntryDecision {
  return {
    id: "positioning",
    label: "Positioning & pricing",
    description: "Price index against the market leader (leader = 1.00).",
    required: true,
    allowCustom: true,
    multi: false,
    options: ctx.industry.positioningPresets.slice(0, 5).map((p) => ({
      id: p.id,
      label: p.label,
      description: p.description,
      actions: [now("price", "set_positioning", { positioning: p.id, priceIndex: p.priceIndex.value })],
      assumptions: [
        packAssumption(`as-pos-${p.id}-gm`, `Gross margin ${p.gmDeltaPct.value >= 0 ? "+" : ""}${p.gmDeltaPct.value} pts vs the industry base`, p.gmDeltaPct, p.gmDeltaPct.value, "positioning"),
      ],
    })),
  };
}

function channelDecision(ctx: GameContext): EntryDecision {
  const companyHas = new Set(ctx.company.channelIds);
  const presets: { id: string; label: string; description: string; channels: ChannelId[] }[] = [
    { id: "stores_only", label: "Stores only", description: "Physical stores in the standard format; no local web shop yet.", channels: ["stores"] },
    { id: "stores_ecommerce", label: "Stores + e-commerce", description: "Stores plus a local web shop served from the nearest DC.", channels: ["stores", "ecommerce"] },
    {
      id: "ecommerce_click_collect",
      label: "E-commerce + click & collect",
      description: "Online first; click & collect lifts online sales once stores exist.",
      channels: ["ecommerce", "click_collect"],
    },
    {
      id: "stores_b2b",
      label: "Stores + B2B alongside",
      description: "Stores with trade accounts and deliveries for business customers.",
      channels: companyHas.has("ecommerce") ? ["stores", "ecommerce", "b2b"] : ["stores", "b2b"],
    },
  ];
  if (ctx.industry.online.marketplaceUplift.value > 1) {
    presets.push({ id: "stores_marketplace", label: "Stores + e-commerce + marketplaces", description: "Adds third-party marketplaces for reach.", channels: ["stores", "ecommerce", "marketplace"] });
  }
  return {
    id: "channels",
    label: "Channel mix",
    description: "Which channels open with the entry.",
    required: true,
    allowCustom: true,
    multi: false,
    options: presets.map((p) => ({ id: p.id, label: p.label, description: p.description, actions: [now("channel", "set_channels", { channels: p.channels })] })),
  };
}

function budgetDecision(state: WorldState, ctx: GameContext): EntryDecision {
  const cur = ctx.industry.currency;
  const budget = entryBudgetOf(state);
  const presets = [
    { id: "cautious", label: "Cautious", mult: 0.6, pace: 1, text: "one opening per quarter" },
    { id: "planned", label: "Planned", mult: 1, pace: 2, text: "two openings per quarter" },
    { id: "accelerated", label: "Accelerated", mult: 1.6, pace: 4, text: "four openings per quarter" },
  ];
  return {
    id: "budget_pace",
    label: "Budget & pace",
    description: "Year-1 capex envelope and how fast stores open.",
    required: true,
    allowCustom: true,
    multi: false,
    options: presets.map((p) => {
      const envelope = Math.round(budget * p.mult);
      return {
        id: p.id,
        label: p.label,
        description: `${fmtMoney(envelope, cur)} envelope, ${p.text}.${envelope > budget ? " The part above the entry budget is moved from group budgets." : ""}`,
        actions: [now("finance", "set_budget", { capexEnvelope: envelope }), now("timing", "set_pace", { storesPerQuarter: p.pace })],
      };
    }),
  };
}

/**
 * Interface contract: `entryOptions(state, gameCtx) → { decisions, defaults }`.
 * Generic: every preset is derived from the packs (entry modes, positioning presets, cities,
 * channels, the entry budget); defaults are World State 0's editable entry assumptions.
 */
export function entryOptions(state: WorldState, ctx: GameContext): EntryOptions {
  const ids = new Set<string>(ENTRY_DEFAULT_IDS);
  const defaults = state.company.assumptions.filter((a) => ids.has(a.id) || (a.editable === true && a.createdRound === 0 && a.owner === "player"));
  return {
    decisions: [entryModeDecision(ctx), footprintDecision(state, ctx), positioningDecision(ctx), channelDecision(ctx), budgetDecision(state, ctx)],
    defaults: structuredClone(defaults),
  };
}

// ---------------------------------------------------------------------------
// normalizeEntryMove
// ---------------------------------------------------------------------------

export interface NormalizedEntryMove {
  move: Move;
  /** True if anything was rewritten. */
  changed: boolean;
  capexEnvelope?: number;
  storesPerQuarter?: number;
  cities: string[];
  /** Assumptions added by the normalisation (also on move.assumptions). */
  assumptions: Assumption[];
  /** Human-readable notes on what was rewritten. */
  notes: string[];
  warnings: string[];
}

const key = (a: LeverAction) => `${a.lever}.${a.action}`;
const isStoreOpening = (a: LeverAction) =>
  (key(a) === "capacity.open_stores" || key(a) === "location.enter_city") && a.timing === "now" && num(a.params, ["leadTimeQ", "leadTime"]) === undefined;

function normaliseChannel(raw: string): ChannelId | undefined {
  const k = raw.toLowerCase().replace(/[\s&-]+/g, "_");
  const aliases: Record<string, ChannelId> = { e_commerce: "ecommerce", online: "ecommerce", webshop: "ecommerce", click_and_collect: "click_collect", store: "stores", marketplaces: "marketplace" };
  const id = aliases[k] ?? k;
  return (["stores", "ecommerce", "click_collect", "b2b", "marketplace"] as const).find((c) => c === id);
}

/**
 * Resolves the Entry setup directives (see file header) into executable lever actions:
 * - stores of the footprint are spread over the selected cities (largest first) and opened in
 *   batches of `storesPerQuarter`, each batch with leadTimeQ = pack lead time + batch index
 *   (capex is still booked in the decision quarter: the model books capex on decision);
 * - with an acquisition entry mode the footprint counts the acquired stores (organic = n − acquired);
 * - several channel choices on an entry move become one channel.set_channels (the union);
 * - the capex envelope becomes an assumption; any part above the entry cash becomes
 *   finance.reallocate_budget (budget moved from the group);
 * - the "marketing % of revenue" default becomes marketing.set_spend when the move sets no spend.
 * Moves without directives on a company that already has stores are returned unchanged.
 */
export function normalizeEntryMove(state: WorldState, move: Move, ctx: GameContext): NormalizedEntryMove {
  const p = modelInputs(ctx);
  const notes: string[] = [];
  const warnings: string[] = [];
  const added: Assumption[] = [];
  const others: LeverAction[] = [];
  const acquisitions: LeverAction[] = [];
  const openings: LeverAction[] = [];
  const channelSets: ChannelId[][] = [];
  const enabled: ChannelId[] = [];
  let envelope: number | undefined;
  let pace: number | undefined;
  let cityOverride: string[] | undefined;
  let rewritten = false;

  for (const a of move.actions) {
    const k = key(a);
    if (k === "finance.set_budget") {
      envelope = num(a.params, ["capexEnvelope", "amount", "value"]);
      rewritten = true;
    } else if (k === "timing.set_pace") {
      pace = num(a.params, ["storesPerQuarter", "pace", "n"]);
      rewritten = true;
    } else if (k === "location.select_cities") {
      const ids = list(a.params, ["cities", "city"]).map((c) => {
        const id = resolveCityId(c, ctx);
        if (!id) warnings.push(`City "${c}" is not in the country data; ignored.`);
        return id;
      });
      cityOverride = ids.filter((x): x is string => x !== undefined);
      rewritten = true;
    } else if (k === "channel.set_channels") {
      channelSets.push(list(a.params, ["channels", "channel"]).map(normaliseChannel).filter((c): c is ChannelId => c !== undefined));
    } else if (k === "channel.enable" || k === "channel.enable_channel") {
      enabled.push(...list(a.params, ["channel", "channels", "id"]).map(normaliseChannel).filter((c): c is ChannelId => c !== undefined));
      if (k === "channel.enable") rewritten = true;
    } else if (k === "price.set_index") {
      // Legacy UI name: a pack preset → set_positioning, else a raw price index.
      const pos = String(a.params.positioning ?? "");
      const preset = ctx.industry.positioningPresets.find((x) => x.id === pos);
      const pi = num(a.params, ["priceIndex", "index", "value"]);
      others.push(preset ? { ...a, action: "set_positioning", params: { positioning: preset.id, priceIndex: preset.priceIndex.value } } : { ...a, action: "set_price_index", params: { priceIndex: pi ?? 1 } });
      rewritten = true;
    } else if (k === "partnership.acquire_chain" && a.timing === "now") {
      acquisitions.push(a);
    } else if (isStoreOpening(a)) {
      openings.push(a);
    } else {
      others.push(a);
    }
  }

  const modeAction = move.actions.find((a) => key(a) === "partnership.set_entry_mode");
  const modeId = modeAction ? String(modeAction.params.entryMode ?? modeAction.params.mode ?? modeAction.params.id ?? "") : state.company.strategy.entryMode;
  const mode: EntryModeDef | undefined = ctx.industry.entryModes.find((m) => m.id === modeId);
  const entryLike = !hasStores(state) && (rewritten || modeAction !== undefined);

  if (!entryLike && !rewritten) {
    return { move, changed: false, cities: [], assumptions: [], notes, warnings };
  }

  // Channels
  const channelActions: LeverAction[] = [];
  if (entryLike && (channelSets.length > 0 || enabled.length > 0)) {
    const union = [...new Set([...channelSets.flat(), ...enabled])];
    channelActions.push(now("channel", "set_channels", { channels: union }));
    if (channelSets.length + (enabled.length > 0 ? 1 : 0) > 1) notes.push(`Channel choices combined: ${union.join(", ")}.`);
  } else {
    for (const set of channelSets) channelActions.push(now("channel", "set_channels", { channels: set }));
    if (enabled.length > 0) channelActions.push(now("channel", "enable_channel", { channels: [...new Set(enabled)] }));
  }

  // Cities
  const fromActions = openings.flatMap((a) => [...list(a.params, ["cities"]), ...list(a.params, ["city", "cityId", "region", "location"]).slice(0, 1)]);
  const resolved = (cityOverride && cityOverride.length > 0 ? cityOverride : fromActions.map((c) => resolveCityId(c, ctx)).filter((x): x is string => x !== undefined));
  const cities = [...new Set(resolved)];
  if (cities.length === 0) cities.push(citiesBySize(ctx)[0].id);

  // Acquisitions: fill the city, count the stores
  const acquisitionMode = ctx.industry.entryModes.find((m) => m.storesAcquired !== undefined);
  let acquired = 0;
  const acqActions = acquisitions.map((a) => {
    acquired += Math.round(num(a.params, ["stores", "n", "count"]) ?? acquisitionMode?.storesAcquired?.value ?? 0);
    return a.params.city === undefined && a.params.cityId === undefined ? { ...a, params: { ...a.params, city: cities[0] } } : a;
  });

  // Store openings: spread over cities, batched by pace
  const total = openings.reduce((s, a) => s + Math.max(0, Math.round(num(a.params, ["n", "stores", "count"]) ?? 1)), 0);
  let organic = total;
  if (entryLike && acquired > 0 && total > 0) {
    organic = Math.max(0, total - acquired);
    notes.push(`The footprint of ${total} stores includes ${acquired} acquired; ${organic} new store(s) are opened.`);
    added.push({
      id: "as-entry-footprint-includes-acquired",
      text: `Year-1 footprint of ${total} stores counts the ${acquired} acquired stores`,
      value: organic,
      confidence: "assumption",
      provenance: "assumption",
      owner: "player",
      editable: true,
      category: "location",
      createdRound: state.meta.round,
    });
  }
  const storeActions: LeverAction[] = [];
  if (openings.length > 0 && organic > 0) {
    const perCity = new Map<string, number>(cities.map((c) => [c, 0]));
    for (let i = 0; i < organic; i++) perCity.set(cities[i % cities.length], (perCity.get(cities[i % cities.length]) ?? 0) + 1);
    // Cluster-wise sequence: the first city fills first.
    const sequence = cities.flatMap((c) => Array.from({ length: perCity.get(c) ?? 0 }, () => c));
    const batch = pace !== undefined && pace >= 1 ? Math.round(pace) : organic;
    const packLead = hasStores(state) ? p.openingLeadTimeQ : Math.max(p.openingLeadTimeQ, Math.round(mode?.leadTimeQ.value ?? 0));
    const template = openings[0];
    for (let b = 0; b * batch < sequence.length; b++) {
      const counts = new Map<string, number>();
      for (const c of sequence.slice(b * batch, (b + 1) * batch)) counts.set(c, (counts.get(c) ?? 0) + 1);
      for (const [city, n] of counts) storeActions.push({ ...template, lever: "capacity", action: "open_stores", params: { n, city, leadTimeQ: packLead + b } });
    }
    if (storeActions.length > 1) notes.push(`${organic} store(s) across ${cities.length} cit${cities.length === 1 ? "y" : "ies"}${pace ? `, ${batch} per quarter` : ""}.`);
  }

  // Budget envelope
  const finance: LeverAction[] = [];
  if (envelope !== undefined && envelope > 0) {
    added.push({
      id: "as-entry-capexEnvelope",
      text: `Year-1 capex envelope: ${fmtMoney(envelope, ctx.industry.currency)}`,
      value: envelope,
      confidence: "assumption",
      provenance: "user_provided",
      owner: "player",
      editable: true,
      category: "budget",
      createdRound: state.meta.round,
    });
    const cash = state.company.kpis.cash;
    if (envelope > cash) {
      finance.push(now("finance", "reallocate_budget", { amount: Math.round(envelope - cash) }));
      notes.push(`${fmtMoney(envelope - cash, ctx.industry.currency)} of the envelope is moved from group budgets (entry cash ${fmtMoney(cash, ctx.industry.currency)}).`);
    }
  }
  if (pace !== undefined) notes.push(`Pace: ${pace} opening(s) per quarter.`);

  // Marketing default (% of revenue) → a quarterly spend
  const marketing: LeverAction[] = [];
  const hasMarketing = [...others].some((a) => a.lever === "marketing");
  if (entryLike && !hasMarketing && state.company.operating.marketingQ === 0) {
    const pctA = [...(move.assumptions ?? []), ...state.company.assumptions].find((a) => a.id === "as-marketingPctOfRevenue" && typeof a.value === "number");
    const pct = (pctA?.value as number | undefined) ?? 0;
    const setAction = channelActions.find((a) => a.action === "set_channels");
    const finalChannels: string[] = setAction ? list(setAction.params, ["channels"]) : [...state.company.strategy.channels, ...enabled];
    const online = finalChannels.includes("ecommerce") || finalChannels.includes("marketplace");
    const base = (organic + acquired) * p.matureRevenuePerStoreQ + (online ? p.online.baseRevenueQ : 0);
    const spend = Math.round((pct / 100) * base);
    if (spend > 0) {
      marketing.push(now("marketing", "set_spend", { marketingQ: spend }));
      added.push({
        id: "as-entry-marketingQ",
        text: `Marketing spend ${fmtMoney(spend, ctx.industry.currency)} per quarter (${pct}% of the planned run-rate revenue)`,
        value: spend,
        confidence: pctA?.confidence ?? "assumption",
        provenance: "inferred",
        owner: "player",
        editable: true,
        category: "marketing",
        affects: ["company.operating.marketingQ"],
        createdRound: state.meta.round,
      });
    }
  }

  const actions = [...others, ...channelActions, ...acqActions, ...(openings.length > 0 && organic === 0 ? [] : storeActions.length > 0 ? storeActions : openings), ...finance, ...marketing];
  const seen = new Set<string>();
  const assumptions = [...(move.assumptions ?? []), ...added].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  return {
    move: { ...move, actions, assumptions },
    changed: true,
    ...(envelope !== undefined ? { capexEnvelope: envelope } : {}),
    ...(pace !== undefined ? { storesPerQuarter: pace } : {}),
    cities,
    assumptions: added,
    notes,
    warnings,
  };
}
