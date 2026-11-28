// Strategy Analyst (PROMPT §6 #3; U2): move suggestions across postures, and free-text → Move
// with `requiredAssumptions` for missing details (mock = keyword/lever parser over the pack vocabulary).
import { AnalystParseSchema, AnalystSuggestSchema } from "../../schemas";
import { LEVER_CATALOGUE, findLeverAction } from "../../model/levers";
import type { Rng } from "../../rng";
import type {
  AnalystOpportunity,
  AnalystParse,
  AnalystSuggest,
  Assumption,
  ChannelId,
  GameContext,
  LeverAction,
  LeverId,
  Move,
  MovePosture,
  WorldState,
} from "../../types";
import { buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { fmtMoney, joinList, stripDot } from "../text";
import type { AgentContext, AgentDef } from "../types";

const card = ROLE_CARDS.analyst;
const INTERNAL = [{ type: "internal" as const, actorId: "analyst" }];
const POSTURES: MovePosture[] = ["attack", "defend", "adapt", "wait", "retreat"];

function catalogueText(): string {
  return LEVER_CATALOGUE.map((e) => `${e.lever}.${e.action}(${e.params}): ${e.description}`).join("\n");
}

function hash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Keeps only actions known to the lever catalogue (canonical names); reports the rest. */
export function validateMoveActions(move: Move): { move: Move; dropped: string[] } {
  const dropped: string[] = [];
  const actions: LeverAction[] = [];
  for (const a of move.actions) {
    const entry = findLeverAction(a.lever, a.action);
    if (!entry) {
      dropped.push(`${a.lever}.${a.action}`);
      continue;
    }
    actions.push({ ...a, lever: entry.lever, action: entry.action });
  }
  return { move: { ...move, actions }, dropped };
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export interface AnalystSuggestInput {
  /** Number of moves (3–5, default 4). */
  count?: number;
}

function largestFreeCities(game: GameContext, state: WorldState): string[] {
  const used = new Set([...state.company.footprint.map((f) => f.city), ...state.company.pipeline.map((p) => p.city)]);
  const all = [...game.country.cities].sort((a, b) => b.population.value - a.population.value);
  const free = all.filter((c) => !used.has(c.id));
  return (free.length ? free : all).map((c) => c.id);
}

function cityName(game: GameContext, id: string): string {
  return game.country.cities.find((c) => c.id === id)?.name ?? id;
}

function suggestMock(ctx: AgentContext<AnalystSuggestInput>, rng: Rng): AnalystSuggest {
  const { game, state } = ctx;
  const round = state.meta.round;
  const cities = largestFreeCities(game, state);
  const k = state.company.kpis;
  const lv = game.industry.levers;
  const campaign = Math.max(50_000, Math.round((lv.matureRevenuePerStoreQ.value * 0.1) / 10_000) * 10_000);
  const channels = state.company.strategy.channels;
  const nextChannel = (["ecommerce", "click_collect", "b2b", "marketplace"] as ChannelId[]).find((c) => !channels.includes(c));
  const leader = [...game.industry.competitors].sort((a, b) => b.marketSharePct.value - a.marketSharePct.value)[0];
  const n = 2 + rng.int(0, 2);
  const mk = (posture: MovePosture, title: string, actions: LeverAction[], rationale: string): Move => ({ id: `mv-r${round}-${posture}`, title, posture, actions, rationale, source: "analyst" });
  const now = (lever: LeverId, action: string, params: LeverAction["params"]): LeverAction => ({ lever, action, params, timing: "now" });

  const moves: Move[] = [
    mk("attack", `Open ${n} stores in ${cityName(game, cities[0])} with a launch campaign`, [now("capacity", "open_stores", { n, city: cities[0] }), now("marketing", "campaign", { amount: campaign, rounds: 1 })], `Build a visible cluster in the largest open city; lead time ${lv.openingLeadTimeQ.value} quarter(s), capex about ${fmtMoney(lv.capexPerStore.value * n, game.industry.currency)}.`),
    mk("defend", `Sharpen prices on overlapping lines${leader ? ` against ${leader.name}` : ""}`, [now("price", "change_price", { pct: -3 }), now("people", "training", {})], "Protect traffic where switching is likely without starting a broad price war; train staff to win on service."),
    mk("adapt", nextChannel ? `Add ${nextChannel.replace("_", " ")} and renegotiate supplier terms` : "Renegotiate supplier terms and add services", [...(nextChannel ? [now("channel", "enable_channel", { channel: nextChannel })] : [now("assortment", "add_services", { pct: 1 })]), now("partnership", "supplier_deal", { gmPct: 1 })], "Change the business model at the margin instead of adding fixed cost."),
    mk("wait", "Hold the plan and wait for the competitor response", [{ lever: "timing", action: "wait_for_signal", params: { signal: "incumbent price move" }, timing: "conditional", condition: "market leader cuts prices by more than 5%" }], "Keep options open until the first reactions are visible; costs time, not cash."),
  ];
  const stressed = k.homeMarketStrain > 1 || k.cash - k.capexCommitted < lv.capexPerStore.value * 2;
  if (stressed || (ctx.input?.count ?? 4) >= 5) {
    moves.push(mk("retreat", state.company.pipeline.length ? "Pause unbooked openings and protect cash" : "Cut marketing and delay the next step", state.company.pipeline.length ? [now("exit", "pause", {})] : [now("marketing", "cut_spend", { pct: 20 }), now("timing", "delay", { quarters: 1 })], stressed ? "Cash headroom or home-market strain is tight; buy time." : "A low-cost fallback if early signals disappoint."));
  }
  const count = Math.min(5, Math.max(3, ctx.input?.count ?? moves.length));
  const opportunities: AnalystOpportunity[] = state.opportunities.slice(0, 2).map((o) => ({
    kind: o.kind,
    title: o.title,
    description: o.description,
    suggestedLevers: o.suggestedLevers,
    urgency: o.urgency,
    justification: o.justification ?? `Raised by rule ${o.ruleId ?? o.id}`,
    triggeredBy: o.triggeredBy,
  }));
  return {
    moves: moves.slice(0, count),
    opportunities,
    tradeoffs: `Attack buys share at the cost of cash and management load; defend protects traffic but gives up margin; adapt is cheap but slow; waiting keeps cash but cedes the first-mover window.`,
  };
}

export function createAnalystSuggestAgent(): AgentDef<AnalystSuggestInput, AnalystSuggest> {
  return {
    id: "analyst.suggest",
    role: "analyst",
    title: `${card.title}: move suggestions`,
    group: "blue_internal",
    tier: card.tier,
    scope: [],
    phase: "CHOOSE_MOVE",
    outputSchema: AnalystSuggestSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: AnalystSuggestSchema,
        viewers: INTERNAL,
        retrieverId: "analyst",
        task: `Propose ${ctx.input?.count ?? "3–5"} meaningfully different moves with different postures, using only the lever catalogue. Add 0–3 opportunities or threats and explain the trade-offs.`,
        sections: [{ title: "LEVER CATALOGUE (lever.action(params))", body: catalogueText() }],
      });
    },
    mock: suggestMock,
    finalize(output, ctx, info) {
      const warnings: string[] = [];
      const round = ctx.state.meta.round;
      let moves: Move[] = [];
      for (const m of output.moves) {
        const v = validateMoveActions(m);
        if (v.dropped.length) warnings.push(`analyst.suggest: unknown lever actions dropped from "${m.title}": ${v.dropped.join(", ")}`);
        if (v.move.actions.length) moves.push({ ...v.move, source: "analyst" });
      }
      const postures = new Set(moves.map((m) => m.posture));
      if (moves.length < 3 || postures.size < Math.min(3, moves.length)) {
        const fb = info.fallback();
        for (const m of fb.moves) {
          if (moves.length >= 5) break;
          if (!postures.has(m.posture)) {
            moves.push(m);
            postures.add(m.posture);
          }
        }
        if (info.source === "live") warnings.push("analyst.suggest: too few valid or diverse moves; filled from the mock");
      }
      moves = moves.slice(0, 5).map((m, i) => ({ ...m, id: `mv-r${round}-${i + 1}-${m.posture}` }));
      return { output: { ...output, moves }, warnings };
    },
    describe: (o) => ({ summary: `Analyst: ${o.moves.map((m) => `${m.posture}: ${m.title}`).join(" | ")}`, effectsCount: 0 }),
  };
}

// ---------------------------------------------------------------------------
// Free text → Move
// ---------------------------------------------------------------------------

export interface AnalystParseInput {
  text: string;
}

interface Num {
  value: number;
  index: number;
}

const MONEY_UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, millions: 1e6, bn: 1e9, billion: 1e9 };

function findNumbers(text: string, re: RegExp): Num[] {
  const out: Num[] = [];
  for (const m of text.matchAll(re)) out.push({ value: Number(m[1].replace(",", ".")), index: m.index ?? 0 });
  return out;
}

function money(text: string): number | undefined {
  const m = /(\d+(?:[.,]\d+)?)\s*(k|thousand|mn|m|million|millions|bn|billion)\b/i.exec(text) ?? /[€$£]\s*(\d+(?:[.,]\d+)?)\s*(k|m|bn)?\b/i.exec(text);
  if (!m) return undefined;
  const unit = (m[2] ?? "").toLowerCase();
  return Number(m[1].replace(",", ".")) * (MONEY_UNITS[unit] ?? 1);
}

interface Rule {
  lever: LeverId;
  action: string;
  re: RegExp;
  posture: MovePosture;
}

/** Generic English decision vocabulary → lever actions (company/country words come from the packs). */
const RULES: Rule[] = [
  { lever: "partnership", action: "acquire_chain", re: /\b(acquire|acquisition|buy (?:a |the )?(?:local )?(?:chain|retailer|competitor)|take over)\b/, posture: "attack" },
  { lever: "partnership", action: "joint_venture", re: /\b(joint venture|jv|alliance|partner with)\b/, posture: "adapt" },
  { lever: "partnership", action: "supplier_deal", re: /\bsupplier\b/, posture: "adapt" },
  { lever: "partnership", action: "landlord_deal", re: /\b(landlord|rent deal|lease deal)\b/, posture: "adapt" },
  { lever: "exit", action: "withdraw_market", re: /\b(exit|leave|withdraw from) the (?:market|country)\b/, posture: "retreat" },
  { lever: "exit", action: "close_stores", re: /\bclose\b.*\bstores?\b/, posture: "retreat" },
  { lever: "exit", action: "pause", re: /\b(pause|freeze)\b/, posture: "retreat" },
  { lever: "capacity", action: "open_stores", re: /\b(open|launch|build|add|enter)\b[^.;]*\b(stores?|shops?|outlets?|branches)\b|\b(stores?|shops?) in\b/, posture: "attack" },
  { lever: "capacity", action: "open_dc", re: /\b(distribution cent(?:re|er)|\bdc\b|warehouse)\b/, posture: "adapt" },
  { lever: "operations", action: "add_logistics_capacity", re: /\b(3pl|third-party logistics|logistics capacity)\b/, posture: "adapt" },
  { lever: "operations", action: "set_service_level", re: /\bservice level\b/, posture: "defend" },
  { lever: "price", action: "price_match", re: /\bmatch\b[^.;]*\bprices?\b|\bprice match/, posture: "defend" },
  { lever: "price", action: "price_increase", re: /\b(raise|increase)\b[^.;]*\bprices?\b/, posture: "adapt" },
  { lever: "price", action: "price_cut", re: /\b(cut|lower|reduce|undercut|cheaper|discount)\b[^.;]*\bprices?\b|\bprice cut\b|\bundercut\b/, posture: "attack" },
  { lever: "price", action: "promotion", re: /\b(promotion|promo|sale campaign)\b/, posture: "attack" },
  { lever: "assortment", action: "private_label", re: /\b(private label|own brand|own-brand)\b/, posture: "adapt" },
  { lever: "assortment", action: "add_services", re: /\b(add|offer|launch)\b[^.;]*\bservices?\b/, posture: "adapt" },
  { lever: "marketing", action: "cut_spend", re: /\b(cut|reduce)\b[^.;]*\b(marketing|advertising)\b/, posture: "retreat" },
  { lever: "marketing", action: "campaign", re: /\b(campaign|advertis\w*|marketing push|brand awareness)\b/, posture: "attack" },
  { lever: "finance", action: "raise_capital", re: /\b(raise (?:capital|money|funds|equity)|financing|loan|borrow|debt)\b/, posture: "adapt" },
  { lever: "finance", action: "cut_costs", re: /\bcut costs?\b|\bcost cuts?\b/, posture: "retreat" },
  { lever: "people", action: "hire_country_manager", re: /\bcountry manag\w*\b/, posture: "adapt" },
  { lever: "people", action: "wage_change", re: /\bwages?\b|\bpay rise\b|\bsalar\w+\b/, posture: "defend" },
  { lever: "people", action: "training", re: /\btrain\w*\b/, posture: "defend" },
  { lever: "people", action: "hire", re: /\bhire\b|\brecruit\w*\b/, posture: "adapt" },
  { lever: "timing", action: "accelerate", re: /\b(accelerate|speed up|faster|bring forward)\b/, posture: "attack" },
  { lever: "timing", action: "delay", re: /\b(delay|postpone|later)\b/, posture: "wait" },
  { lever: "timing", action: "wait_for_signal", re: /\b(wait|hold off|watch and see)\b/, posture: "wait" },
];

const CHANNEL_WORDS: { id: ChannelId; re: RegExp }[] = [
  { id: "click_collect", re: /\bclick\s*(?:&|and|-)?\s*collect\b/ },
  { id: "ecommerce", re: /\b(e-?commerce|online|web ?shop|webstore)\b/ },
  { id: "b2b", re: /\b(b2b|trade customers|business customers|workshops?)\b/ },
  { id: "marketplace", re: /\bmarketplaces?\b/ },
];

function assumption(owner: string, id: string, text: string, value: Assumption["value"], category: string, affects: string[], round: number): Assumption {
  return { id, text, ...(value !== undefined ? { value } : {}), confidence: "assumption", provenance: "assumption", owner, editable: true, category, affects, createdRound: round };
}

/** Deterministic keyword/lever parser (the mock of the free-text parse). */
export function parseMoveText(text: string, game: GameContext, state: WorldState): AnalystParse {
  const round = state.meta.round;
  const raw = text.trim();
  const t = ` ${raw.toLowerCase()} `;
  const owner = "analyst";
  const actions: LeverAction[] = [];
  const req: Assumption[] = [];
  const warnings: string[] = [];
  const postures: MovePosture[] = [];
  const said: string[] = [];

  const cityHit = [...game.country.cities].sort((a, b) => b.name.length - a.name.length).find((c) => t.includes(c.name.toLowerCase()) || t.includes(` ${c.id.toLowerCase()} `));
  const defaultCity = largestFreeCities(game, state)[0];
  const storeNums = findNumbers(t, /(\d+)\s*(?:new\s+)?(?:stores?|shops?|outlets?|branches)\b/g);
  const pct = findNumbers(t, /(\d+(?:[.,]\d+)?)\s*(?:%|per ?cent|percent)/g)[0]?.value;
  const amount = money(t);
  const timing: LeverAction["timing"] = /\b(if|when|once|unless)\b/.test(t) ? "conditional" : /\bnext quarter\b/.test(t) ? "next_quarter" : "now";
  const condition = timing === "conditional" ? /\b(?:if|when|once|unless)\b([^.;]*)/.exec(t)?.[1]?.trim() : undefined;
  const push = (lever: LeverId, action: string, params: LeverAction["params"], words: string) => {
    if (actions.some((a) => a.lever === lever && a.action === action)) return;
    actions.push({ lever, action, params, timing, ...(condition && timing === "conditional" ? { condition } : {}) });
    said.push(words);
  };

  // Pack vocabulary first: entry modes and positioning presets.
  for (const m of game.industry.entryModes) {
    if (t.includes(m.label.toLowerCase()) || t.includes(` ${m.id.replace(/[_-]/g, " ")} `)) {
      push("partnership", "set_entry_mode", { entryMode: m.id }, `entry mode "${m.label}"`);
      postures.push("adapt");
    }
  }
  for (const p of game.industry.positioningPresets) {
    if (t.includes(p.label.toLowerCase()) || t.includes(p.id.replace(/[_-]/g, " "))) {
      push("price", "set_positioning", { positioning: p.id }, `positioning "${p.label}"`);
      postures.push(p.priceIndex.value < 1 ? "attack" : "adapt");
    }
  }

  for (const r of RULES) {
    if (!r.re.test(t)) continue;
    const city = cityHit?.id;
    switch (r.action) {
      case "open_stores": {
        if (actions.some((a) => a.action === "acquire_chain")) continue;
        const n = storeNums[0]?.value;
        if (n === undefined) req.push(assumption(owner, `ra-r${round}-stores-n`, "Number of stores not stated; assumed 2 for the first wave", 2, "capacity", ["company.pipeline"], round));
        if (!city) req.push(assumption(owner, `ra-r${round}-stores-city`, `City not stated; assumed ${cityName(game, defaultCity)} (largest city without stores)`, defaultCity, "location", ["company.pipeline"], round));
        push("capacity", "open_stores", { n: n ?? 2, city: city ?? defaultCity }, `open ${n ?? 2} store(s) in ${cityName(game, city ?? defaultCity)}`);
        break;
      }
      case "acquire_chain": {
        const n = storeNums[0]?.value;
        if (n === undefined) req.push(assumption(owner, `ra-r${round}-acq-stores`, "Size of the acquired chain not stated; assumed 3 stores", 3, "partnership", ["company.pipeline"], round));
        if (!city) req.push(assumption(owner, `ra-r${round}-acq-city`, `Location of the target not stated; assumed ${cityName(game, defaultCity)}`, defaultCity, "location", ["company.pipeline"], round));
        if (amount === undefined) req.push(assumption(owner, `ra-r${round}-acq-price`, "Purchase price not stated; the pack's price per store is used", undefined, "financing", ["company.operating.acquisitionsQ"], round));
        push("partnership", "acquire_chain", { stores: n ?? 3, city: city ?? defaultCity, ...(amount !== undefined ? { price: amount } : {}) }, `acquire a ${n ?? 3}-store chain`);
        break;
      }
      case "close_stores":
        push("exit", "close_stores", { n: storeNums[0]?.value ?? 1, ...(city ? { city } : {}) }, `close ${storeNums[0]?.value ?? 1} store(s)`);
        if (storeNums[0] === undefined) req.push(assumption(owner, `ra-r${round}-close-n`, "Number of stores to close not stated; assumed 1", 1, "capacity", ["company.footprint"], round));
        break;
      case "price_cut":
      case "price_increase":
      case "promotion": {
        const p = pct ?? (r.action === "promotion" ? 10 : r.action === "price_cut" ? 5 : 3);
        if (pct === undefined) req.push(assumption(owner, `ra-r${round}-${r.action}-pct`, `Size of the price change not stated; assumed ${p}%`, p, "pricing", ["company.kpis.priceIndex"], round));
        push("price", r.action, r.action === "promotion" ? { pct: p, rounds: 1 } : { pct: p }, `${r.action.replace("_", " ")} of ${p}%`);
        break;
      }
      case "campaign": {
        const a = amount ?? Math.max(50_000, Math.round((game.industry.levers.matureRevenuePerStoreQ.value * 0.1) / 10_000) * 10_000);
        if (amount === undefined) req.push(assumption(owner, `ra-r${round}-campaign`, `Campaign budget not stated; assumed ${fmtMoney(a, game.industry.currency)} for one quarter`, a, "marketing", ["company.operating.marketingQ"], round));
        push("marketing", "campaign", { amount: a, rounds: 1 }, `campaign of ${fmtMoney(a, game.industry.currency)}`);
        break;
      }
      case "cut_spend":
        push("marketing", "cut_spend", { pct: pct ?? 20 }, `cut marketing by ${pct ?? 20}%`);
        if (pct === undefined) req.push(assumption(owner, `ra-r${round}-cut-mkt`, "Size of the marketing cut not stated; assumed 20%", 20, "marketing", ["company.operating.marketingQ"], round));
        break;
      case "raise_capital":
        if (amount === undefined) req.push(assumption(owner, `ra-r${round}-financing`, "Financing amount and terms not stated; amount must be confirmed before it counts as cash", undefined, "financing", ["company.operating.financingQ"], round));
        push("finance", "raise_capital", { amount: amount ?? 0 }, amount !== undefined ? `raise ${fmtMoney(amount, game.industry.currency)}` : "raise capital (amount open)");
        break;
      case "cut_costs":
        push("finance", "cut_costs", { pct: pct ?? 5 }, `cut costs by ${pct ?? 5}%`);
        break;
      case "wage_change":
        push("people", "wage_change", { pct: pct ?? 3 }, `change wages by ${pct ?? 3}%`);
        if (pct === undefined) req.push(assumption(owner, `ra-r${round}-wages`, "Wage change not stated; assumed +3%", 3, "staffing", ["company.operating.wageMult"], round));
        break;
      case "hire": {
        const heads = findNumbers(t, /(\d+)\s*(?:people|staff|heads|employees|hires)\b/g)[0]?.value;
        push("people", "hire", { heads: heads ?? 3 }, `hire ${heads ?? 3} people`);
        if (heads === undefined) req.push(assumption(owner, `ra-r${round}-hire`, "Number of hires not stated; assumed 3", 3, "staffing", ["company.kpis.staff"], round));
        break;
      }
      case "delay":
      case "accelerate": {
        const q = findNumbers(t, /(\d+)\s*quarters?\b/g)[0]?.value ?? 1;
        push("timing", r.action, { quarters: q }, `${r.action} by ${q} quarter(s)`);
        break;
      }
      case "wait_for_signal":
        push("timing", "wait_for_signal", { signal: condition ?? "competitor reaction" }, "wait for a signal");
        break;
      case "supplier_deal":
        push("partnership", "supplier_deal", { gmPct: 1 }, "a supplier agreement");
        req.push(assumption(owner, `ra-r${round}-supplier`, "Supplier terms not stated; assumed +1 gross-margin point", 1, "supply_chain", ["company.operating.termsSqueezePct"], round));
        break;
      case "landlord_deal":
        push("partnership", "landlord_deal", { rentPct: pct !== undefined ? -pct : -5 }, "a landlord agreement");
        break;
      case "joint_venture": {
        const partner = game.industry.partnerTypes.find((p) => t.includes(p.name.toLowerCase()))?.id ?? "local-partner";
        push("partnership", "joint_venture", { partner }, `a joint venture with ${partner}`);
        req.push(assumption(owner, `ra-r${round}-jv`, "Joint-venture terms (cost, margin, fees) not stated; neutral terms assumed", undefined, "partnership", ["company.operating"], round));
        break;
      }
      default:
        push(r.lever, r.action, {}, r.action.replace(/_/g, " "));
    }
    postures.push(r.posture);
  }

  for (const ch of CHANNEL_WORDS) {
    if (!ch.re.test(t)) continue;
    const disable = /\b(close|shut|stop|drop)\b[^.;]*\b(online|e-?commerce|marketplace|b2b|click)/.test(t);
    push("channel", disable ? "disable_channel" : "enable_channel", { channel: ch.id }, `${disable ? "close" : "open"} the ${ch.id.replace("_", " ")} channel`);
    postures.push(disable ? "retreat" : "adapt");
  }

  if (!actions.length) {
    push("none", "keep_plan", {}, "keep the current plan");
    postures.push("wait");
    warnings.push("No lever could be identified in the text; interpreted as keeping the current plan.");
  }
  if (cityHit === undefined && /\b(in|to)\s+[A-Z]/.test(raw) && actions.some((a) => a.action === "open_stores")) warnings.push("A place name was given that is not in the country pack; the default city was used.");
  if (timing === "conditional") warnings.push(`Conditional timing: "${condition ?? "condition"}" must be confirmed as a signal.`);

  // Unmapped clauses: parts with no recognised keyword.
  const clauses = raw.split(/[.;]|,| and | but /i).map((c) => c.trim()).filter((c) => c.length > 3);
  const known = (c: string) => {
    const l = ` ${c.toLowerCase()} `;
    return RULES.some((r) => r.re.test(l)) || CHANNEL_WORDS.some((w) => w.re.test(l)) || game.industry.entryModes.some((m) => l.includes(m.label.toLowerCase())) || game.industry.positioningPresets.some((p) => l.includes(p.label.toLowerCase())) || /\d/.test(l) || /\b(if|when|once)\b/.test(l);
  };
  const unmapped = actions[0]?.action === "keep_plan" ? (raw ? [raw] : []) : clauses.filter((c) => !known(c));

  const counts = new Map<MovePosture, number>();
  for (const p of postures) counts.set(p, (counts.get(p) ?? 0) + 1);
  const posture = POSTURES.reduce((best, p) => ((counts.get(p) ?? 0) > (counts.get(best) ?? 0) ? p : best), postures[0] ?? "wait");
  const move: Move = {
    id: `mv-custom-r${round}-${hash(raw)}`,
    title: raw.length > 80 ? `${raw.slice(0, 77)}…` : raw || "Keep the current plan",
    posture,
    actions,
    rationale: `Player decision: ${raw || "(empty)"}`,
    source: "player_custom",
    ...(req.length ? { assumptions: req } : {}),
  };
  return {
    move,
    interpretation: `I understood this as: ${joinList(said)}${timing !== "now" ? ` (${timing === "next_quarter" ? "next quarter" : `only if ${condition ?? "the condition holds"}`})` : ""}.`,
    warnings,
    requiredAssumptions: req,
    unmapped: unmapped.map(stripDot),
  };
}

export function createAnalystParseAgent(): AgentDef<AnalystParseInput, AnalystParse> {
  return {
    id: "analyst.parse",
    role: "analyst",
    title: `${card.title}: decision parser`,
    group: "blue_internal",
    tier: card.tier,
    scope: [],
    phase: "CHOOSE_MOVE",
    outputSchema: AnalystParseSchema,
    buildPrompt(ctx) {
      const cities = ctx.game.country.cities.map((c) => `${c.id} (${c.name})`).join(", ");
      const modes = ctx.game.industry.entryModes.map((m) => `${m.id} (${m.label})`).join(", ");
      const pos = ctx.game.industry.positioningPresets.map((p) => `${p.id} (${p.label})`).join(", ");
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: AnalystParseSchema,
        viewers: INTERNAL,
        retrieverId: "analyst",
        task:
          "Translate the player's decision into one Move made of lever actions from the catalogue. Say how you understood it (\"I understood this as: …\"). " +
          "If critical details are missing (amounts, store counts, cities, terms), DO NOT invent them silently: list each one in requiredAssumptions " +
          "(confidence \"assumption\", provenance \"assumption\", editable true) and use that assumed value in the params. Put text you could not map in unmapped.",
        sections: [
          { title: "PLAYER DECISION (free text)", body: ctx.input.text },
          { title: "LEVER CATALOGUE (lever.action(params))", body: catalogueText() },
          { title: "VOCABULARY", body: `cities: ${cities}\nentry modes: ${modes}\npositioning presets: ${pos}\nchannels: stores, ecommerce, click_collect, b2b, marketplace` },
        ],
      });
    },
    mock: (ctx) => parseMoveText(ctx.input.text, ctx.game, ctx.state),
    finalize(output, ctx, info) {
      const warnings: string[] = [];
      const v = validateMoveActions(output.move);
      if (v.dropped.length) warnings.push(`analyst.parse: unknown lever actions dropped: ${v.dropped.join(", ")}`);
      if (!v.move.actions.length) {
        if (info.source === "live") warnings.push("analyst.parse: no valid lever action in the LLM parse; used the keyword parser");
        const fb = info.fallback();
        return { output: fb, warnings: [...warnings] };
      }
      const owner = "analyst";
      const requiredAssumptions = output.requiredAssumptions.map((a) => ({ ...a, owner: a.owner || owner, editable: a.editable ?? true }));
      const move: Move = { ...v.move, source: "player_custom", ...(requiredAssumptions.length ? { assumptions: requiredAssumptions } : {}) };
      return { output: { ...output, move, requiredAssumptions, unmapped: [...output.unmapped, ...v.dropped] }, warnings };
    },
    describe: (o) => ({ summary: `Parse: ${o.interpretation}${o.requiredAssumptions.length ? ` (${o.requiredAssumptions.length} required assumption(s))` : ""}`, effectsCount: 0 }),
  };
}
