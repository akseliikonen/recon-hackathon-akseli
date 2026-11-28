/**
 * PROMPT §4.3 lever effect functions. Each (lever, action) has a deterministic handler whose
 * parameters come from the packs (costs, lead times, capacities). A move becomes a pure PLAN:
 * Effects on inputs (`company.operating.*`, `company.kpis.priceIndex`, `company.strategy.*`),
 * new pipeline entries (U7 lead times), commitments (U7), structural footprint/pipeline changes,
 * a move event, warnings and required assumptions. Levers never write derived KPIs or cash.
 *
 * `applyMove` applies a plan through the injected effect reducer (world/effects.ts `applyEffects`)
 * and then `recomputeDerived`. Unknown or unmappable actions are not blocked: they produce a
 * warning and a low-confidence assumption.
 */
import { ChannelIdSchema } from "../schemas";
import type {
  Assumption,
  ChannelId,
  Commitment,
  Effect,
  EntryModeDef,
  GameContext,
  LeverAction,
  LeverId,
  LeverParamValue,
  Move,
  PipelineEntry,
  WorldEvent,
  WorldState,
} from "../types";
import { cityOf, entryModeOf, modelInputs, type ModelInputs } from "./params";
import { leaderPriceIndex, recomputeDerived } from "./stateModel";

// ---------------------------------------------------------------------------
// Injected effect reducer (world/effects.ts, written by another task)
// ---------------------------------------------------------------------------

export interface ApplyEffectsOpts {
  source?: string;
  round?: number;
  eventId?: string;
  moveId?: string;
  [key: string]: unknown;
}
export interface ApplyEffectsResult {
  state: WorldState;
  applied: Effect[];
  rejected: { effect: Effect; reason: string }[];
}
/** Contract: `applyEffects(state, effects, ctx, opts) → { state, applied, rejected }` (bivariant opts). */
export type ApplyEffectsFn = {
  bivarianceHack(state: WorldState, effects: Effect[], ctx: GameContext, opts?: ApplyEffectsOpts): ApplyEffectsResult;
}["bivarianceHack"];
export interface LeverDeps {
  applyEffects: ApplyEffectsFn;
}

// ---------------------------------------------------------------------------
// Plan shape
// ---------------------------------------------------------------------------

/** Changes to arrays of objects that Effects cannot express. Applied by `applyMove`. */
export type StructuralOp =
  | { kind: "close_stores"; city?: string; stores: number }
  | { kind: "cancel_pipeline"; ids: string[] }
  | { kind: "reschedule_pipeline"; id: string; opensRound: number };

export interface MovePlan {
  effects: Effect[];
  pipeline: PipelineEntry[];
  commitments: Commitment[];
  events: WorldEvent[];
  warnings: string[];
  requiredAssumptions: Assumption[];
  structural: StructuralOp[];
}

export interface ApplyMoveResult {
  state: WorldState;
  events: WorldEvent[];
  warnings: string[];
  applied: Effect[];
  rejected: { effect: Effect; reason: string }[];
  requiredAssumptions: Assumption[];
  plan: MovePlan;
}

// ---------------------------------------------------------------------------
// Handler plumbing
// ---------------------------------------------------------------------------

interface HandlerCtx {
  state: WorldState;
  ctx: GameContext;
  p: ModelInputs;
  move: Move;
  action: LeverAction;
  index: number;
  /** Round the action takes effect (round + 1 for next_quarter pipeline actions). */
  startRound: number;
  plan: MovePlan;
}
type Handler = (h: HandlerCtx) => void;

function num(params: Record<string, LeverParamValue>, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = params[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}
function str(params: Record<string, LeverParamValue>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = params[k];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    if (Array.isArray(v) && v.length > 0) return v[0];
  }
  return undefined;
}
function list(params: Record<string, LeverParamValue>, keys: string[]): string[] | undefined {
  for (const k of keys) {
    const v = params[k];
    if (Array.isArray(v)) return v;
    if (typeof v === "string" && v.trim() !== "") return v.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return undefined;
}

function eff(h: HandlerCtx, path: string, op: Effect["op"], value: number | string, reason: string, durationRounds?: number) {
  const e: Effect = { path, op, value, reason, source: "player" };
  if (durationRounds !== undefined && durationRounds >= 1) e.durationRounds = Math.round(durationRounds);
  h.plan.effects.push(e);
}

function assume(h: HandlerCtx, key: string, text: string, extra: Partial<Assumption> = {}) {
  h.plan.requiredAssumptions.push({
    id: `as-${h.move.id}-${h.index}-${key}`,
    text,
    confidence: "assumption",
    provenance: "inferred",
    owner: "levers",
    editable: true,
    createdRound: h.state.meta.round,
    ...extra,
  });
}

function commit(h: HandlerCtx, key: string, c: Omit<Commitment, "id" | "madeRound" | "status" | "sourceMoveId"> & { madeRound?: number }) {
  h.plan.commitments.push({
    id: `cm-${h.move.id}-${h.index}-${key}`,
    madeRound: c.madeRound ?? h.startRound,
    status: "active",
    sourceMoveId: h.move.id,
    ...c,
  });
}

const label = (h: HandlerCtx) => `${h.action.lever}.${h.action.action}`;

/** City id from an id or a (case-insensitive) name; unknown → first country city + warning. */
function resolveCity(h: HandlerCtx, raw: string | undefined): string {
  const cities = h.ctx.country.cities;
  if (raw) {
    const byId = cityOf(raw, h.ctx);
    if (byId) return byId.id;
    const byName = cities.find((c) => c.name.toLowerCase() === raw.toLowerCase() || c.id.toLowerCase() === raw.toLowerCase());
    if (byName) return byName.id;
  }
  const fallback = cities[0].id;
  h.plan.warnings.push(`${label(h)}: city "${raw ?? "(none)"}" is not in the country pack; using ${fallback}.`);
  assume(h, "city", `Stores go to ${fallback} (city "${raw ?? "unspecified"}" not in the country data)`, { category: "location", value: fallback });
  return fallback;
}

function storesOpenIn(state: WorldState, city?: string) {
  return state.company.footprint.filter((f) => !city || f.city === city).reduce((s, f) => s + f.stores, 0);
}

function hasAnyStores(state: WorldState) {
  return state.company.footprint.length > 0 || state.company.pipeline.length > 0;
}

/** The pack entry mode that describes acquisitions (one with `storesAcquired`), if any. */
function acquisitionMode(ctx: GameContext): EntryModeDef | undefined {
  return ctx.industry.entryModes.find((m) => m.storesAcquired !== undefined);
}

function normaliseChannel(raw: string): ChannelId | undefined {
  const k = raw.toLowerCase().replace(/[\s&-]+/g, "_");
  const aliases: Record<string, ChannelId> = {
    e_commerce: "ecommerce",
    ecom: "ecommerce",
    online: "ecommerce",
    webshop: "ecommerce",
    click_and_collect: "click_collect",
    click_collect: "click_collect",
    clickcollect: "click_collect",
    click_c: "click_collect",
    marketplaces: "marketplace",
    store: "stores",
  };
  const id = aliases[k] ?? k;
  return ChannelIdSchema.safeParse(id).success ? (id as ChannelId) : undefined;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

const openStores: Handler = (h) => {
  const { p, ctx, state } = h;
  const n = Math.round(num(h.action.params, ["n", "stores", "count"]) ?? 1);
  if (n <= 0) {
    h.plan.warnings.push(`${label(h)}: store count ${n} ignored.`);
    return;
  }
  const city = resolveCity(h, str(h.action.params, ["city", "cityId", "region", "location"]));
  const mode = entryModeOf(state, ctx);
  const packLead = hasAnyStores(state) ? p.openingLeadTimeQ : Math.max(p.openingLeadTimeQ, Math.round(mode?.leadTimeQ.value ?? 0));
  const asked = num(h.action.params, ["leadTimeQ", "leadTime"]);
  let lead = packLead;
  if (asked !== undefined) {
    if (asked < packLead) h.plan.warnings.push(`${label(h)}: lead time ${asked}Q is shorter than the pack lead time ${packLead}Q (U7); using ${packLead}Q.`);
    else lead = Math.round(asked);
  }
  h.plan.pipeline.push({
    id: `pl-${h.move.id}-${h.index}`,
    city,
    stores: n,
    decidedRound: h.startRound,
    opensRound: h.startRound + lead,
    earliestOpensRound: h.startRound + packLead,
    capexPerStore: p.capexPerStore * (mode?.capexMult.value ?? 1),
    sourceMoveId: h.move.id,
  });
};

const openDc: Handler = (h) => {
  const { p } = h;
  commit(h, "dc-capex", { kind: "capex", description: "Local distribution centre (capex)", amount: p.dcCapex });
  commit(h, "dc-lease", { kind: "lease", description: "Local distribution centre (running costs)", amountPerQ: p.dcOpexQ });
  eff(h, "company.operating.logisticsCapacityStores", "add", p.dcCapacityStores, "New local DC adds logistics capacity");
};

const addLogistics: Handler = (h) => {
  const stores = num(h.action.params, ["stores", "capacity", "n"]) ?? h.p.dcCapacityStores / 2;
  const costQ = num(h.action.params, ["costQ", "cost"]) ?? (h.p.dcOpexQ * stores) / Math.max(1, h.p.dcCapacityStores) * 1.2;
  eff(h, "company.operating.logisticsCapacityStores", "add", stores, "Third-party logistics capacity");
  commit(h, "3pl", { kind: "contract", description: `Third-party logistics for ${stores} stores`, amountPerQ: costQ });
  if (num(h.action.params, ["costQ", "cost"]) === undefined)
    assume(h, "3pl-cost", "3PL costs ≈ 1.2 × own-DC running cost per store served", { category: "operations", value: costQ });
};

const closeStores = (h: HandlerCtx, city: string | undefined, nAsked: number | "all") => {
  const available = storesOpenIn(h.state, city);
  let n = nAsked === "all" ? available : Math.round(nAsked);
  if (n > available) {
    h.plan.warnings.push(`${label(h)}: asked to close ${n} stores but only ${available} are open${city ? ` in ${city}` : ""}.`);
    n = available;
  }
  if (n <= 0) return;
  h.plan.structural.push({ kind: "close_stores", city, stores: n });
  eff(h, "company.operating.extraCostsQ", "add", n * h.p.closeStoreCost, `Closure costs for ${n} stores`, 1);
};

const cancelPipeline = (h: HandlerCtx, filter: (e: PipelineEntry) => boolean, why: string) => {
  const entries = h.state.company.pipeline.filter(filter);
  if (entries.length === 0) return;
  const unbooked = entries.filter((e) => e.decidedRound >= h.state.meta.round);
  const sunk = entries.filter((e) => e.decidedRound < h.state.meta.round);
  h.plan.structural.push({ kind: "cancel_pipeline", ids: entries.map((e) => e.id) });
  if (sunk.length > 0) {
    const amount = sunk.reduce((s, e) => s + e.stores * e.capexPerStore, 0);
    h.plan.warnings.push(`${label(h)}: ${why}; ${Math.round(amount)} of capex was already spent on cancelled openings (sunk).`);
  }
  void unbooked;
};

const freezeCapex: Handler = (h) => cancelPipeline(h, (e) => e.decidedRound >= h.state.meta.round, "capex frozen");

const exitMarket: Handler = (h) => {
  closeStores(h, undefined, "all");
  cancelPipeline(h, () => true, "market exit");
  for (const ch of h.state.company.strategy.channels.filter((c) => c !== "stores"))
    eff(h, "company.strategy.channels", "remove", ch, "Market exit");
};

const withdrawRegion: Handler = (h) => {
  const raw = str(h.action.params, ["city", "cityId", "region"]);
  if (!raw) {
    h.plan.warnings.push(`${label(h)}: no city given; nothing withdrawn.`);
    return;
  }
  const city = resolveCity(h, raw);
  closeStores(h, city, "all");
  cancelPipeline(h, (e) => e.city === city, `withdrawal from ${city}`);
};

const setChannel = (on: boolean): Handler => (h) => {
  const raws = list(h.action.params, ["channel", "channels", "id"]) ?? [];
  if (raws.length === 0) h.plan.warnings.push(`${label(h)}: no channel given.`);
  for (const raw of raws) {
    const ch = normaliseChannel(raw);
    if (!ch) {
      h.plan.warnings.push(`${label(h)}: unknown channel "${raw}" (known: ${ChannelIdSchema.options.join(", ")}).`);
      continue;
    }
    eff(h, "company.strategy.channels", on ? "push" : "remove", ch, `${on ? "Open" : "Close"} channel ${ch}`);
  }
};

const setChannels: Handler = (h) => {
  const wanted = new Set<ChannelId>();
  for (const raw of list(h.action.params, ["channels", "channel"]) ?? []) {
    const ch = normaliseChannel(raw);
    if (ch) wanted.add(ch);
    else h.plan.warnings.push(`${label(h)}: unknown channel "${raw}".`);
  }
  const current = new Set(h.state.company.strategy.channels);
  for (const ch of wanted) if (!current.has(ch)) eff(h, "company.strategy.channels", "push", ch, `Open channel ${ch}`);
  for (const ch of current) if (!wanted.has(ch)) eff(h, "company.strategy.channels", "remove", ch, `Close channel ${ch}`);
};

const PRICE = "company.kpis.priceIndex";
const changePrice = (sign: 1 | -1 | 0): Handler => (h) => {
  const pct = num(h.action.params, ["pct", "percent", "changePct"]) ?? 0;
  const factor = sign === 0 ? 1 + pct / 100 : 1 + (sign * Math.abs(pct)) / 100;
  if (factor <= 0 || pct === 0) {
    h.plan.warnings.push(`${label(h)}: price change of ${pct}% ignored.`);
    return;
  }
  eff(h, PRICE, "mul", factor, `Price change ${((factor - 1) * 100).toFixed(1)}%`);
};
const promotion: Handler = (h) => {
  const pct = Math.abs(num(h.action.params, ["pct", "percent", "discountPct"]) ?? 10);
  const rounds = num(h.action.params, ["rounds", "quarters", "durationRounds"]) ?? 1;
  eff(h, PRICE, "mul", 1 - pct / 100, `Promotion −${pct}%`, Math.max(1, rounds));
};
const priceMatch: Handler = (h) => eff(h, PRICE, "set", leaderPriceIndex(h.state, h.ctx), "Match the market leader's prices");
const setPriceIndex: Handler = (h) => {
  const v = num(h.action.params, ["priceIndex", "index", "value"]);
  if (v === undefined || v <= 0) {
    h.plan.warnings.push(`${label(h)}: no valid priceIndex given.`);
    return;
  }
  eff(h, PRICE, "set", v, `Price index set to ${v}`);
};
const setPositioning: Handler = (h) => {
  const id = str(h.action.params, ["positioning", "preset", "id"]);
  const preset = h.ctx.industry.positioningPresets.find((p) => p.id === id || p.label.toLowerCase() === id?.toLowerCase());
  if (!preset) {
    h.plan.warnings.push(`${label(h)}: positioning "${id}" is not a pack preset; kept as text, price unchanged.`);
    assume(h, "positioning", `Custom positioning "${id}" keeps the current price index and margin`, { category: "positioning" });
    if (id) eff(h, "company.strategy.positioning", "set", id, "Custom positioning");
    return;
  }
  eff(h, "company.strategy.positioning", "set", preset.id, `Positioning: ${preset.label}`);
  eff(h, PRICE, "set", preset.priceIndex.value, `Positioning ${preset.label} price level`);
};

const setEntryMode: Handler = (h) => {
  const id = str(h.action.params, ["entryMode", "mode", "id"]);
  const mode = h.ctx.industry.entryModes.find((m) => m.id === id);
  if (!mode) {
    h.plan.warnings.push(`${label(h)}: entry mode "${id}" is not in the industry pack.`);
    assume(h, "entry-mode", `Entry mode "${id}" behaves like own stores (no pack data)`, { category: "entry_mode" });
  }
  if (id) eff(h, "company.strategy.entryMode", "set", id, `Entry mode: ${mode?.label ?? id}`);
};

const privateLabel: Handler = (h) => {
  const pct = num(h.action.params, ["pct", "gmPct", "points"]) ?? 1;
  const cap = h.p.margin.maxPrivateLabelPct;
  if (h.state.company.operating.privateLabelPct + pct > cap)
    h.plan.warnings.push(`${label(h)}: private label/services gain is capped at ${cap} GM points by the pack.`);
  eff(h, "company.operating.privateLabelPct", "add", pct, `Private label / services +${pct} GM pts`);
};
const category = (sign: 1 | -1): Handler => (h) => {
  const given = num(h.action.params, ["demandPct", "pct"]);
  const pct = Math.abs(given ?? 2);
  eff(h, "company.operating.demandMult", "mul", 1 + (sign * pct) / 100, `${sign > 0 ? "Add" : "Remove"} category`);
  if (given === undefined)
    assume(h, "category", `A category change moves demand by ${sign > 0 ? "+" : "−"}${pct}%`, { category: "assortment", value: pct });
};

const setSpend: Handler = (h) => {
  const v = num(h.action.params, ["marketingQ", "amount", "spendQ", "spend", "value"]);
  if (v === undefined || v < 0) {
    h.plan.warnings.push(`${label(h)}: no valid marketing spend given.`);
    return;
  }
  eff(h, "company.operating.marketingQ", "set", v, `Marketing spend ${v} per quarter`);
};
const changeSpend = (sign: 1 | -1): Handler => (h) => {
  const amount = num(h.action.params, ["amount", "marketingQ"]);
  const pct = num(h.action.params, ["pct", "percent"]);
  if (amount !== undefined) eff(h, "company.operating.marketingQ", "add", sign * Math.abs(amount), "Marketing spend change");
  else if (pct !== undefined) eff(h, "company.operating.marketingQ", "mul", Math.max(0, 1 + (sign * Math.abs(pct)) / 100), "Marketing spend change");
  else h.plan.warnings.push(`${label(h)}: give amount or pct.`);
};
const campaign: Handler = (h) => {
  const amount = num(h.action.params, ["amount", "budget", "marketingQ"]) ?? 0;
  const rounds = num(h.action.params, ["rounds", "quarters"]) ?? 1;
  if (amount <= 0) {
    h.plan.warnings.push(`${label(h)}: campaign budget missing.`);
    return;
  }
  eff(h, "company.operating.marketingQ", "add", amount, "Marketing campaign", Math.max(1, rounds));
};

const acquireChain: Handler = (h) => {
  const { p, ctx, state } = h;
  const mode = acquisitionMode(ctx);
  const nGiven = num(h.action.params, ["stores", "n", "count"]);
  const n = Math.round(nGiven ?? mode?.storesAcquired?.value ?? 0);
  if (n <= 0) {
    h.plan.warnings.push(`${label(h)}: no store count for the acquisition.`);
    return;
  }
  const price =
    num(h.action.params, ["price", "amount", "cost"]) ??
    (nGiven === undefined && mode?.upfrontCost ? mode.upfrontCost.value : n * p.acquisitionCostPerStore);
  const city = resolveCity(h, str(h.action.params, ["city", "cityId", "region"]) ?? state.company.footprint[0]?.city ?? ctx.country.cities[0].id);
  const lead = Math.max(1, Math.round(mode?.leadTimeQ.value ?? p.openingLeadTimeQ));
  eff(h, "company.operating.acquisitionsQ", "add", price, `Acquisition of a local chain (${n} stores)`);
  h.plan.pipeline.push({
    id: `pl-${h.move.id}-${h.index}`,
    city,
    stores: n,
    decidedRound: h.startRound,
    opensRound: h.startRound + lead,
    earliestOpensRound: h.startRound + lead,
    capexPerStore: p.capexPerStore * (mode?.capexMult.value ?? 1),
    sourceMoveId: h.move.id,
    acquired: true,
  });
  commit(h, "acq", {
    kind: "partnership",
    description: `Acquisition of ${n} stores; integration until round ${h.startRound + lead}`,
    amount: price,
    untilRound: h.startRound + lead,
    counterpartyId: str(h.action.params, ["target", "counterpartyId"]),
  });
  const extraLoad = mode?.managementLoad.value;
  if (extraLoad) eff(h, "company.operating.managementLoad", "add", extraLoad, "Acquisition integration load", lead);
};

const supplierDeal: Handler = (h) => {
  const gm = num(h.action.params, ["gmPct", "pct", "points"]) ?? 1;
  eff(h, "company.operating.termsSqueezePct", "add", -gm, `Supplier deal +${gm} GM pts`);
  const rounds = num(h.action.params, ["rounds", "quarters"]);
  commit(h, "supplier", {
    kind: "supply",
    description: `Supplier agreement (+${gm} GM pts)`,
    untilRound: rounds !== undefined ? h.startRound + rounds : undefined,
    counterpartyId: str(h.action.params, ["partner", "counterpartyId"]),
  });
};
const landlordDeal: Handler = (h) => {
  const rentPct = num(h.action.params, ["rentPct", "pct"]) ?? -5;
  eff(h, "company.operating.costMult", "mul", 1 + (rentPct / 100) * h.p.rentShareOfOpex, `Landlord deal: rent ${rentPct}%`);
  commit(h, "landlord", { kind: "lease", description: `Landlord agreement (rent ${rentPct}%)`, counterpartyId: str(h.action.params, ["partner", "counterpartyId"]) });
};
const genericPartnership: Handler = (h) => {
  const prm = h.action.params;
  const partner = str(prm, ["partner", "counterpartyId", "name"]);
  commit(h, "partner", { kind: "partnership", description: `${h.action.action.replace(/_/g, " ")}${partner ? ` with ${partner}` : ""}`, counterpartyId: partner });
  const costPct = num(prm, ["costPct"]);
  const gmPct = num(prm, ["gmPct"]);
  const demandPct = num(prm, ["demandPct"]);
  const feeQ = num(prm, ["feeQ", "costQ"]);
  if (costPct !== undefined) eff(h, "company.operating.costMult", "mul", 1 + costPct / 100, "Partnership cost effect");
  if (gmPct !== undefined) eff(h, "company.operating.termsSqueezePct", "add", -gmPct, "Partnership margin effect");
  if (demandPct !== undefined) eff(h, "company.operating.demandMult", "mul", 1 + demandPct / 100, "Partnership demand effect");
  if (feeQ !== undefined) h.plan.commitments[h.plan.commitments.length - 1].amountPerQ = feeQ;
  if ([costPct, gmPct, demandPct, feeQ].every((x) => x === undefined))
    assume(h, "partner", `The ${h.action.action.replace(/_/g, " ")} has no direct numeric effect until its terms are known`, { category: "partnership", confidence: "placeholder" });
};

const raiseCapital: Handler = (h) => {
  const amount = num(h.action.params, ["amount", "financingQ", "value"]);
  if (amount === undefined || amount <= 0) {
    h.plan.warnings.push(`${label(h)}: no amount given.`);
    return;
  }
  const ratePct = num(h.action.params, ["ratePct", "interestPct"]);
  eff(h, "company.operating.financingQ", "add", amount, "Raise capital");
  commit(h, "financing", {
    kind: "financing",
    description: `Financing of ${amount}${ratePct !== undefined ? ` at ${ratePct}%` : ""}`,
    amount,
    amountPerQ: ratePct !== undefined ? (amount * ratePct) / 100 / 4 : undefined,
    counterpartyId: str(h.action.params, ["lender", "counterpartyId"]),
  });
  if (amount > h.p.debtCapacity) {
    h.plan.warnings.push(`${label(h)}: ${amount} exceeds the company's debt capacity (${Math.round(h.p.debtCapacity)}).`);
    assume(h, "financing", `Financing of ${amount} beyond debt capacity is secured (equity or new lenders)`, { category: "financing", value: amount, affects: ["company.operating.financingQ"] });
  }
};
const reallocateBudget: Handler = (h) => {
  const amount = num(h.action.params, ["amount", "value"]);
  if (amount === undefined) {
    h.plan.warnings.push(`${label(h)}: no amount given.`);
    return;
  }
  eff(h, "company.operating.financingQ", "add", amount, "Budget reallocated from the home market");
  assume(h, "realloc", `${amount} is moved from home-market budgets without hurting the home plan`, { category: "financing", value: amount });
};
const cutCosts: Handler = (h) => {
  const pct = Math.abs(num(h.action.params, ["pct", "percent"]) ?? 5);
  eff(h, "company.operating.costMult", "mul", 1 - pct / 100, `Cost cut −${pct}%`);
  eff(h, "company.operating.serviceLevel", "mul", 1 - pct / 200, "Cost cuts weigh on service");
};

const hireCountryManager: Handler = (h) => {
  const relief = num(h.action.params, ["loadRelief", "relief"]) ?? 0.2;
  const costQ = num(h.action.params, ["costQ", "cost"]) ?? 3 * h.p.staffCostPerHeadQ;
  eff(h, "company.operating.managementLoad", "add", -relief, "Country manager takes load off the home team");
  commit(h, "cm", { kind: "hiring", description: "Country management team", amountPerQ: costQ });
};
const hire: Handler = (h) => {
  const heads = num(h.action.params, ["heads", "n", "staff"]) ?? 1;
  commit(h, "hire", { kind: "hiring", description: `${heads} extra HQ/support staff`, amountPerQ: heads * h.p.staffCostPerHeadQ });
  eff(h, "company.operating.serviceLevel", "add", Math.min(0.1, heads * 0.005), "Extra support staff");
};
const wageChange: Handler = (h) => {
  const pct = num(h.action.params, ["pct", "percent"]) ?? 0;
  if (pct === 0) {
    h.plan.warnings.push(`${label(h)}: wage change of 0% ignored.`);
    return;
  }
  eff(h, "company.operating.wageMult", "mul", 1 + pct / 100, `Wages ${pct > 0 ? "+" : ""}${pct}%`);
};
const training: Handler = (h) => {
  const amount = num(h.action.params, ["amount", "cost"]) ?? 10 * h.p.staffCostPerHeadQ;
  const gain = num(h.action.params, ["serviceGain"]) ?? 0.02;
  eff(h, "company.operating.extraCostsQ", "add", amount, "Training programme", 1);
  eff(h, "company.operating.serviceLevel", "add", gain, "Training improves service");
};

const serviceLevel: Handler = (h) => {
  const level = num(h.action.params, ["level", "serviceLevel"]);
  const delta = num(h.action.params, ["delta"]);
  const costQ = num(h.action.params, ["costQ", "cost"]);
  if (level !== undefined) eff(h, "company.operating.serviceLevel", "set", level, `Service level ${level}`);
  else eff(h, "company.operating.serviceLevel", "add", delta ?? 0.05, "Service improvement");
  if (costQ !== undefined) commit(h, "service", { kind: "supply", description: "Service-level programme", amountPerQ: costQ });
  else assume(h, "service", "Service-level change has no extra running cost", { category: "operations", confidence: "placeholder" });
};

const delayPipeline: Handler = (h) => {
  const q = Math.max(1, Math.round(num(h.action.params, ["quarters", "rounds", "n"]) ?? 1));
  const city = str(h.action.params, ["city", "cityId"]);
  const entries = h.state.company.pipeline.filter((e) => !city || e.city === city);
  if (entries.length === 0) h.plan.warnings.push(`${label(h)}: nothing in the pipeline to delay.`);
  for (const e of entries) h.plan.structural.push({ kind: "reschedule_pipeline", id: e.id, opensRound: e.opensRound + q });
};
const accelerate: Handler = (h) => {
  const q = Math.max(1, Math.round(num(h.action.params, ["quarters", "rounds", "n"]) ?? 1));
  let blocked = 0;
  for (const e of h.state.company.pipeline) {
    const earliest = Math.max(e.earliestOpensRound ?? e.decidedRound + h.p.openingLeadTimeQ, h.state.meta.round + 1);
    const target = Math.max(earliest, e.opensRound - q);
    if (target < e.opensRound) h.plan.structural.push({ kind: "reschedule_pipeline", id: e.id, opensRound: target });
    else blocked++;
  }
  if (blocked > 0) h.plan.warnings.push(`${label(h)}: ${blocked} pipeline entr${blocked === 1 ? "y" : "ies"} cannot open faster than the pack lead time (U7).`);
};
const noop: Handler = () => {};

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export interface LeverCatalogueEntry {
  lever: LeverId;
  action: string;
  description: string;
  /** Parameter names and meaning (for the Strategy Analyst prompt and the UI). */
  params: string;
  /** Example params (used by tests and prompts). */
  example?: Record<string, LeverParamValue>;
  /** Store/acquisition actions go into the pipeline and honour next_quarter themselves. */
  pipeline?: boolean;
  handler: Handler;
}

const E = (
  lever: LeverId,
  action: string,
  description: string,
  params: string,
  handler: Handler,
  example?: Record<string, LeverParamValue>,
  pipeline?: boolean,
): LeverCatalogueEntry => ({ lever, action, description, params, handler, example, pipeline });

export const LEVER_CATALOGUE: readonly LeverCatalogueEntry[] = [
  E("capacity", "open_stores", "Open new stores (pipeline, opens after the pack lead time, ramp-up curve)", "n, city, leadTimeQ?", openStores, { n: 2, city: "x" }, true),
  E("capacity", "close_stores", "Close stores (closure cost per store)", "n, city?", (h) => closeStores(h, str(h.action.params, ["city"]), num(h.action.params, ["n", "stores"]) ?? 1), { n: 1 }),
  E("capacity", "open_dc", "Open a local distribution centre (capex, running cost, capacity)", "", openDc),
  E("location", "enter_city", "Enter a city with new stores", "n, city", openStores, { n: 1, city: "x" }, true),
  E("location", "withdraw_region", "Close all stores and openings in a city", "city", withdrawRegion, { city: "x" }),
  E("channel", "enable_channel", "Open a channel (ecommerce, click_collect, b2b, marketplace)", "channel | channels[]", setChannel(true), { channel: "ecommerce" }),
  E("channel", "disable_channel", "Close a channel", "channel | channels[]", setChannel(false), { channel: "b2b" }),
  E("channel", "set_channels", "Set the full channel list", "channels[]", setChannels, { channels: ["stores", "ecommerce"] }),
  E("price", "change_price", "Change the price index by pct (−5 = 5% cheaper)", "pct", changePrice(0), { pct: -3 }),
  E("price", "price_cut", "Cut prices by pct", "pct", changePrice(-1), { pct: 5 }),
  E("price", "price_increase", "Raise prices by pct", "pct", changePrice(1), { pct: 3 }),
  E("price", "promotion", "Temporary discount", "pct, rounds", promotion, { pct: 10, rounds: 1 }),
  E("price", "price_match", "Match the market leader's price level", "", priceMatch),
  E("price", "set_price_index", "Set the price index vs the leader", "priceIndex", setPriceIndex, { priceIndex: 0.97 }),
  E("price", "set_positioning", "Adopt a positioning preset (sets price level and margin structure)", "positioning", setPositioning, { positioning: "at_par" }),
  E("assortment", "private_label", "Add private label (GM points, capped by the pack)", "pct", privateLabel, { pct: 1 }),
  E("assortment", "add_services", "Add services (GM points, capped by the pack)", "pct", privateLabel, { pct: 1 }),
  E("assortment", "add_category", "Add a category (demand +demandPct, default 2%)", "category, demandPct?", category(1), { category: "x", demandPct: 2 }),
  E("assortment", "remove_category", "Remove a category (demand −demandPct)", "category, demandPct?", category(-1), { category: "x", demandPct: 2 }),
  E("marketing", "set_spend", "Set marketing spend per quarter", "marketingQ", setSpend, { marketingQ: 200_000 }),
  E("marketing", "increase_spend", "Raise marketing spend", "amount | pct", changeSpend(1), { pct: 20 }),
  E("marketing", "cut_spend", "Cut marketing spend", "amount | pct", changeSpend(-1), { pct: 20 }),
  E("marketing", "campaign", "Temporary campaign on top of the base spend", "amount, rounds", campaign, { amount: 200_000, rounds: 1 }),
  E("partnership", "acquire_chain", "Acquire a local chain (price, refit capex, stores open after the deal lead time, already ramped)", "stores, city, price?", acquireChain, { stores: 3, city: "x" }, true),
  E("partnership", "supplier_deal", "Supplier agreement (GM points)", "gmPct, rounds?, partner?", supplierDeal, { gmPct: 1 }),
  E("partnership", "landlord_deal", "Landlord agreement (rent change in %)", "rentPct, partner?", landlordDeal, { rentPct: -5 }),
  E("partnership", "joint_venture", "Joint venture / alliance (terms as params)", "partner, costPct?, gmPct?, demandPct?, feeQ?", genericPartnership, { partner: "x", feeQ: 50_000 }),
  E("partnership", "set_entry_mode", "Change the entry mode (pack id)", "entryMode", setEntryMode, { entryMode: "greenfield" }),
  E("finance", "raise_capital", "Raise capital (one-off inflow, optional interest)", "amount, ratePct?", raiseCapital, { amount: 5_000_000, ratePct: 6 }),
  E("finance", "freeze_capex", "Cancel openings whose capex is not yet booked", "", freezeCapex),
  E("finance", "reallocate_budget", "Move budget from the home market", "amount", reallocateBudget, { amount: 2_000_000 }),
  E("finance", "cut_costs", "Cut running costs by pct (service suffers a little)", "pct", cutCosts, { pct: 5 }),
  E("people", "hire_country_manager", "Local country management (relieves home management load)", "loadRelief?, costQ?", hireCountryManager),
  E("people", "hire", "Extra HQ/support staff", "heads", hire, { heads: 3 }),
  E("people", "wage_change", "Change wages by pct", "pct", wageChange, { pct: 3 }),
  E("people", "training", "Training programme (one quarter cost, better service)", "amount?, serviceGain?", training),
  E("operations", "open_dc", "Open a local distribution centre", "", openDc),
  E("operations", "add_logistics_capacity", "Third-party logistics capacity", "stores, costQ?", addLogistics, { stores: 10, costQ: 100_000 }),
  E("operations", "set_service_level", "Change the service level", "level | delta, costQ?", serviceLevel, { delta: 0.05, costQ: 50_000 }),
  E("timing", "delay", "Delay pipeline openings", "quarters, city?", delayPipeline, { quarters: 1 }),
  E("timing", "accelerate", "Bring openings forward (never below the pack lead time)", "quarters", accelerate, { quarters: 1 }),
  E("timing", "wait_for_signal", "Wait for a signal (no change)", "signal?", noop),
  E("exit", "close_stores", "Close stores", "n, city?", (h) => closeStores(h, str(h.action.params, ["city"]), num(h.action.params, ["n", "stores"]) ?? 1), { n: 1 }),
  E("exit", "withdraw_region", "Withdraw from a city", "city", withdrawRegion, { city: "x" }),
  E("exit", "pause", "Pause expansion (cancel unbooked openings)", "", freezeCapex),
  E("exit", "withdraw_market", "Leave the market (close all stores, cancel the pipeline, close channels)", "", exitMarket),
  E("none", "keep_plan", "Keep the current plan", "", noop),
];

/** Extra names that LLM parsing tends to produce → canonical action name. */
const ACTION_ALIASES: Record<string, string> = {
  add_stores: "open_stores",
  expand: "open_stores",
  open_store: "open_stores",
  new_stores: "open_stores",
  close_store: "close_stores",
  open_warehouse: "open_dc",
  add_dc: "open_dc",
  launch_ecommerce: "enable_channel",
  add_channel: "enable_channel",
  open_channel: "enable_channel",
  remove_channel: "disable_channel",
  close_channel: "disable_channel",
  cut_price: "price_cut",
  discount: "promotion",
  match_price: "price_match",
  set_price: "set_price_index",
  positioning: "set_positioning",
  add_private_label: "private_label",
  services: "add_services",
  spend: "set_spend",
  set_marketing: "set_spend",
  acquire: "acquire_chain",
  acquisition: "acquire_chain",
  jv: "joint_venture",
  alliance: "joint_venture",
  partner: "joint_venture",
  raise: "raise_capital",
  financing: "raise_capital",
  pause_openings: "freeze_capex",
  hire_staff: "hire",
  wages: "wage_change",
  improve_service: "set_service_level",
  wait: "wait_for_signal",
  postpone: "delay",
  exit: "withdraw_market",
  withdraw: "withdraw_market",
  none: "keep_plan",
  continue: "keep_plan",
};

/** (lever, action) → catalogue entry: exact pair first, then the action name under any lever. */
export function findLeverAction(lever: LeverId, action: string): LeverCatalogueEntry | undefined {
  const a = action.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const name = ACTION_ALIASES[a] ?? a;
  return LEVER_CATALOGUE.find((e) => e.lever === lever && e.action === name) ?? LEVER_CATALOGUE.find((e) => e.action === name);
}

// ---------------------------------------------------------------------------
// planMove / applyMove
// ---------------------------------------------------------------------------

const PUBLIC_LEVERS = new Set<LeverId>(["capacity", "location", "channel", "price", "marketing", "partnership", "exit"]);

export function moveEventId(round: number, moveId: string) {
  return `ev-r${round}-move-${moveId}`;
}

/** Untriggered conditional actions lapse (status "cancelled") after this many rounds. */
export const CONDITIONAL_TTL_ROUNDS = 4;

function scheduleCommitment(h: HandlerCtx, kind: "lever_action" | "conditional"): Commitment {
  const a = h.action;
  return {
    id: `cm-${h.move.id}-${h.index}-${kind === "conditional" ? "cond" : "sched"}`,
    kind: "other",
    description: kind === "conditional" ? `Conditional: ${a.lever}.${a.action} when "${a.condition ?? "?"}"` : `Scheduled for next quarter: ${a.lever}.${a.action}`,
    madeRound: h.state.meta.round,
    ...(kind === "conditional" ? { untilRound: h.state.meta.round + CONDITIONAL_TTL_ROUNDS } : {}),
    status: "active",
    sourceMoveId: h.move.id,
    terms: {
      scheduled: kind,
      lever: a.lever,
      action: a.action,
      params: JSON.stringify(a.params),
      ...(kind === "lever_action" ? { executeRound: h.state.meta.round + 1 } : { condition: a.condition ?? "" }),
    },
  };
}

/** Commitment carrying effects deferred to a later round (next_quarter pipeline actions). */
function deferredEffectsCommitment(h: HandlerCtx, effects: Effect[]): Commitment {
  return {
    id: `cm-${h.move.id}-${h.index}-deferred`,
    kind: "other",
    description: `Deferred effects of ${h.action.lever}.${h.action.action} (round ${h.startRound})`,
    madeRound: h.state.meta.round,
    status: "active",
    sourceMoveId: h.move.id,
    terms: {
      scheduled: "effects",
      lever: h.action.lever,
      action: h.action.action,
      effects: JSON.stringify(effects),
      executeRound: h.startRound,
      visibility: PUBLIC_LEVERS.has(h.action.lever) ? "public" : "private",
    },
  };
}

const isPublicAction = (a: LeverAction) => PUBLIC_LEVERS.has(a.lever);
const describeAction = (a: LeverAction) =>
  `${a.lever}.${a.action}${Object.keys(a.params).length ? ` ${JSON.stringify(a.params)}` : ""}${a.timing !== "now" ? ` (${a.timing})` : ""}`;

/**
 * Pure: what the move would do, without applying anything. Market-facing actions go into the
 * public move event (`ev-r<round>-move-<id>`); finance/people/operations/... actions into an
 * internal event (`…-internal`, private), so outside actors never see them (U3).
 */
export function planMove(state: WorldState, move: Move, ctx: GameContext): MovePlan {
  const p = modelInputs(ctx);
  const plan: MovePlan = { effects: [], pipeline: [], commitments: [], events: [], warnings: [], requiredAssumptions: [], structural: [] };
  const round = state.meta.round;
  const groups = { public: { actions: [] as LeverAction[], effects: [] as Effect[] }, private: { actions: [] as LeverAction[], effects: [] as Effect[] } };

  move.actions.forEach((action, index) => {
    const entry = findLeverAction(action.lever, action.action);
    const h: HandlerCtx = { state, ctx, p, move, action, index, startRound: round, plan };
    const group = isPublicAction(action) ? groups.public : groups.private;
    if (action.lever !== "none") group.actions.push(action);
    const before = plan.effects.length;
    if (!entry) {
      plan.warnings.push(`${action.lever}.${action.action} is not modelled by the state model; recorded as an assumption with no direct numeric effect.`);
      assume(h, "unmodelled", `"${action.lever}.${action.action}" (${JSON.stringify(action.params)}) has no direct numeric effect in the model`, {
        category: action.lever,
        provenance: "assumption",
      });
      return;
    }
    if (action.timing === "conditional") {
      plan.commitments.push(scheduleCommitment(h, "conditional"));
      plan.warnings.push(`${action.lever}.${action.action} is conditional ("${action.condition ?? "no condition given"}"): recorded as a commitment, not executed now.`);
      return;
    }
    if (action.timing === "next_quarter") {
      if (!entry.pipeline) {
        plan.commitments.push(scheduleCommitment(h, "lever_action"));
        return;
      }
      h.startRound = round + 1;
    }
    entry.handler(h);
    const added = plan.effects.slice(before);
    if (h.startRound > round && added.length > 0) {
      // Pipeline actions dated next quarter: their money/load effects wait for that quarter too.
      plan.effects.splice(before);
      plan.commitments.push(deferredEffectsCommitment(h, added));
    } else group.effects.push(...added);
  });

  const event = (suffix: string, g: { actions: LeverAction[]; effects: Effect[] }, visibility: "public" | "private"): WorldEvent => ({
    id: moveEventId(round, move.id) + suffix,
    round,
    wave: 0,
    source: "player",
    type: "move",
    title: suffix ? `${move.title} (internal)` : move.title,
    description: g.actions.map(describeAction).join("; ") || move.rationale,
    effects: [...g.effects],
    evidence: [],
    timestamp: `round-${round}`,
    visibility,
  });
  const hasPrivate = groups.private.actions.length > 0;
  if (groups.public.actions.length > 0 || !hasPrivate) plan.events.push(event("", groups.public, "public"));
  if (hasPrivate) plan.events.push(event("-internal", groups.private, "private"));
  return plan;
}

function applyStructural(state: WorldState, ops: StructuralOp[]) {
  const co = state.company;
  for (const op of ops) {
    if (op.kind === "close_stores") {
      let left = op.stores;
      // Youngest stores close first (least ramped up).
      const order = co.footprint
        .map((f, i) => ({ f, i }))
        .filter(({ f }) => !op.city || f.city === op.city)
        .sort((a, b) => b.f.openedRound - a.f.openedRound);
      for (const { f } of order) {
        if (left <= 0) break;
        const take = Math.min(left, f.stores);
        f.stores -= take;
        left -= take;
      }
      co.footprint = co.footprint.filter((f) => f.stores > 0);
    } else if (op.kind === "cancel_pipeline") {
      const ids = new Set(op.ids);
      co.pipeline = co.pipeline.filter((e) => !ids.has(e.id));
    } else {
      const e = co.pipeline.find((x) => x.id === op.id);
      if (e) e.opensRound = op.opensRound;
    }
  }
}

/** True if the action changes the world now (not unknown, not a no-op, not conditional). */
function isSubstantive(a: LeverAction): boolean {
  if (a.lever === "none" || a.timing === "conditional") return false;
  const entry = findLeverAction(a.lever, a.action);
  return entry !== undefined && entry.handler !== noop;
}

/**
 * Applies a move: plan → injected applyEffects (once per event: public, then internal) →
 * structural changes, pipeline, commitments → recomputeDerived.
 */
export function applyMove(state: WorldState, move: Move, ctx: GameContext, deps: LeverDeps): ApplyMoveResult {
  const plan = planMove(state, move, ctx);
  const round = state.meta.round;
  let cur = state;
  const applied: Effect[] = [];
  const rejected: { effect: Effect; reason: string }[] = [];
  const events: WorldEvent[] = [];
  for (const ev of plan.events) {
    if (ev.effects.length === 0) {
      events.push({ ...ev, effects: [] });
      continue;
    }
    const r = deps.applyEffects(cur, ev.effects, ctx, { source: "player", round, eventId: ev.id, moveId: move.id });
    cur = r.state;
    applied.push(...r.applied);
    rejected.push(...r.rejected);
    events.push({ ...ev, effects: [...r.applied] });
  }
  const s = structuredClone(cur);

  applyStructural(s, plan.structural);
  s.company.pipeline.push(...plan.pipeline);
  s.company.commitments.push(...plan.commitments);
  for (const a of plan.requiredAssumptions) if (!s.company.assumptions.some((x) => x.id === a.id)) s.company.assumptions.push(a);
  if (move.actions.some(isSubstantive) && !s.company.strategy.activeMoves.some((m) => m.id === move.id)) s.company.strategy.activeMoves.push(structuredClone(move));
  for (const e of events) if (!s.eventLog.some((x) => x.id === e.id)) s.eventLog.push(e);

  const warnings = [...plan.warnings, ...rejected.map((x) => `Effect on ${x.effect.path} rejected: ${x.reason}`)];
  return { state: recomputeDerived(s, ctx), events, warnings, applied, rejected, requiredAssumptions: plan.requiredAssumptions, plan };
}

/**
 * Runs what was scheduled for this round or earlier (call after `advanceQuarter`): lever actions
 * with timing "next_quarter", and the deferred effects of next_quarter pipeline actions.
 * Marks those commitments fulfilled. Conditional actions are left alone.
 */
export function runScheduledActions(
  state: WorldState,
  ctx: GameContext,
  deps: LeverDeps,
): { state: WorldState; executed: string[]; events: WorldEvent[]; warnings: string[] } {
  const round = state.meta.round;
  const isDue = (kind: string) => (c: Commitment) => c.status === "active" && c.terms?.scheduled === kind && Number(c.terms.executeRound) <= round;
  const dueActions = state.company.commitments.filter(isDue("lever_action"));
  const dueEffects = state.company.commitments.filter(isDue("effects"));
  if (dueActions.length === 0 && dueEffects.length === 0) return { state, executed: [], events: [], warnings: [] };

  let s = state;
  const events: WorldEvent[] = [];
  const warnings: string[] = [];
  for (const c of dueEffects) {
    const effects = JSON.parse(String(c.terms!.effects ?? "[]")) as Effect[];
    const id = `ev-r${round}-deferred-${c.id}`;
    const r = deps.applyEffects(s, effects, ctx, { source: "player", round, eventId: id, moveId: c.sourceMoveId });
    s = structuredClone(r.state);
    const ev: WorldEvent = {
      id,
      round,
      wave: 0,
      source: "player",
      type: "move",
      title: `Scheduled: ${c.terms!.lever}.${c.terms!.action}`,
      description: c.description,
      effects: [...r.applied],
      evidence: [],
      timestamp: `round-${round}`,
      visibility: c.terms!.visibility === "private" ? "private" : "public",
    };
    if (!s.eventLog.some((x) => x.id === id)) s.eventLog.push(ev);
    events.push(ev);
    warnings.push(...r.rejected.map((x) => `Effect on ${x.effect.path} rejected: ${x.reason}`));
  }
  if (dueActions.length > 0) {
    const actions: LeverAction[] = dueActions.map((c) => ({
      lever: String(c.terms!.lever) as LeverId,
      action: String(c.terms!.action),
      params: JSON.parse(String(c.terms!.params ?? "{}")) as Record<string, LeverParamValue>,
      timing: "now",
    }));
    const first = dueActions[0].sourceMoveId ?? "move";
    const move: Move = {
      id: `${first}-sched-r${round}`,
      title: `Scheduled actions (${actions.map((a) => `${a.lever}.${a.action}`).join(", ")})`,
      posture: "adapt",
      actions,
      rationale: "Decided last quarter with timing next_quarter",
      source: "default",
    };
    const r = applyMove(s, move, ctx, deps);
    s = r.state;
    events.push(...r.events);
    warnings.push(...r.warnings);
  }
  const ids = new Set([...dueActions, ...dueEffects].map((c) => c.id));
  s = structuredClone(s);
  for (const c of s.company.commitments) if (ids.has(c.id)) c.status = "fulfilled";
  return { state: recomputeDerived(s, ctx), executed: [...ids], events, warnings };
}
