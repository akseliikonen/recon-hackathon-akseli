// Tag/keyword based Retriever (PROMPT §5.3, §6): each agent only gets the data slices
// its role may see. No vector DB; slices are built once from the GameContext.
import type { ActorDef, Confidence, DataSnippet, GameContext, Provenance, Retriever, WorldState } from "../types";

export type RetrieverRole =
  | "director"
  | "research"
  | "analyst"
  | "red_team"
  | "scribe"
  | "competitor"
  | "customer"
  | "partner"
  | "regulator"
  | "cfo"
  | "operations"
  | "people"
  | "environment";

interface Policy {
  /** Ordered tags: a snippet is allowed if it carries any; earlier tags rank higher. */
  allow: string[];
  /** A snippet carrying any of these is never returned. */
  deny?: string[];
}


/**
 * What each role may see. "internal" data (cash, plans, constraints) goes only to the
 * white cell, the analyst and the company's own departments (U3 information asymmetry).
 */
export const ROLE_POLICIES: Record<RetrieverRole, Policy> = {
  director: { allow: ["public", "internal", "model", "record:competitor", "record:customer", "record:partner", "record:regulator", "record:public", "record:internal", "baserate", "analogy", "season", "regulation", "macro", "labour", "cities", "consumer", "surprise", "actionmenu", "clamps"] },
  analyst: { allow: ["strategy", "model", "internal", "public", "market", "record:competitor", "record:customer", "record:partner", "baserate", "analogy", "season", "regulation", "macro", "cities", "actionmenu:competitor"] },
  red_team: { allow: ["baserate", "analogy", "strategy", "internal", "model", "surprise", "market", "public", "record:competitor", "record:partner", "season", "regulation", "macro"] },
  research: { allow: ["analogy", "baserate", "public", "market", "regulation", "macro", "labour", "cities", "consumer", "record:competitor", "record:regulator"], deny: ["internal"] },
  scribe: { allow: ["public", "strategy", "market"], deny: ["financial"] },
  competitor: {
    allow: ["record:competitor", "market", "competitors-public", "analogy", "baserate", "actionmenu:competitor", "season", "public", "regulation"],
    deny: ["internal", "financial", "strategy", "model", "private-terms"],
  },
  customer: { allow: ["record:customer", "market", "season", "competitors-public", "public", "actionmenu:customer", "consumer", "baserate"], deny: ["internal", "financial", "strategy", "model"] },
  partner: { allow: ["record:partner", "cities", "market", "season", "public", "actionmenu:partner", "baserate", "regulation", "competitors-public"], deny: ["internal", "financial", "strategy"] },
  regulator: { allow: ["record:regulator", "record:public", "regulation", "labour", "market", "public", "analogy", "actionmenu:regulator", "actionmenu:public", "baserate", "macro", "competitors-public"], deny: ["internal", "financial", "strategy", "model"] },
  cfo: { allow: ["agent:cfo", "financial", "strategy", "model", "macro", "baserate", "season", "public", "market"] },
  operations: { allow: ["agent:operations", "operations", "model", "season", "strategy", "public", "market"], deny: ["financial"] },
  people: { allow: ["agent:people", "people", "labour", "operations", "model", "public", "strategy"], deny: ["financial"] },
  environment: { allow: ["macro", "season", "surprise", "regulation", "market", "public", "baserate", "clamps"], deny: ["internal", "financial", "strategy"] },
};

const CONF_RANK: Record<Confidence, number> = { verified: 3, estimate: 2, assumption: 1, placeholder: 0 };
const PROV_RANK: Record<Provenance, number> = { fact: 3, user_provided: 2, inferred: 1, assumption: 0 };

/** Weakest confidence/provenance among all facts nested in a value. */
function weakest(value: unknown): { confidence?: Confidence; provenance?: Provenance } {
  let conf: Confidence | undefined;
  let prov: Provenance | undefined;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.confidence === "string" && typeof o.provenance === "string" && "value" in o) {
        const c = o.confidence as Confidence;
        const p = o.provenance as Provenance;
        if (conf === undefined || CONF_RANK[c] < CONF_RANK[conf]) conf = c;
        if (prov === undefined || PROV_RANK[p] < PROV_RANK[prov]) prov = p;
      }
      for (const k of Object.keys(o)) walk(o[k]);
    }
  };
  walk(value);
  return { confidence: conf, provenance: prov };
}

function snippet(id: string, title: string, tags: string[], content: unknown, source: string): DataSnippet {
  const w = weakest(content);
  return { id, title, tags, content, source, ...(w.confidence ? { confidence: w.confidence } : {}), ...(w.provenance ? { provenance: w.provenance } : {}) };
}

/** Builds every slice of a GameContext with its tags. */
export function buildSnippets(ctx: GameContext): DataSnippet[] {
  const { company, country, industry } = ctx;
  const out: DataSnippet[] = [];
  const src = { company: `company:${company.meta.id}`, country: `country:${country.countryCode}`, industry: `industry:${industry.industryId}` };

  // --- company: public face vs internals
  out.push(snippet("company.public", `${company.identity.name}: public profile`, ["company", "public"], {
    name: company.identity.name, hq: company.identity.hq, homeCountry: company.identity.homeCountry,
    homeMarkets: company.homeMarkets.map((m) => ({ countryCode: m.countryCode, name: m.name, stores: m.stores })),
    channels: company.channels, categories: company.assortment.categories, services: company.assortment.services,
    description: company.identity.description,
  }, src.company));
  out.push(snippet("company.financials", "Company financials and cash", ["company", "internal", "financial"], { financials: company.financials, management: company.management }, src.company));
  out.push(snippet("company.store-economics", "Store economics", ["company", "internal", "financial", "operations"], company.storeEconomics, src.company));
  out.push(snippet("company.strategy", "Capabilities, constraints and goals", ["company", "internal", "strategy"], { capabilities: company.capabilities, constraints: company.constraints, strategicGoals: company.strategicGoals, riskAppetite: company.riskAppetite }, src.company));
  out.push(snippet("company.priorities", "Internal priorities competing for capital and management", ["company", "internal", "strategy", "financial", "operations"], { internalPriorities: company.internalPriorities, management: company.management }, src.company));
  out.push(snippet("company.logistics", "Logistics and DC capacity", ["company", "internal", "operations"], company.logistics, src.company));
  out.push(snippet("company.entry-defaults", "Entry defaults (editable assumptions)", ["company", "internal", "strategy", "operations", "people"], company.entryDefaults, src.company));
  out.push(snippet("company.people", "Employees and staffing assumptions", ["company", "internal", "people"], { employees: company.employees, staffPerStore: company.storeEconomics.staffPerStore, staffing: company.entryDefaults.staffing }, src.company));

  // --- market (public)
  out.push(snippet("market.overview", `${industry.name}: market overview`, ["market", "public"], { currency: industry.currency, ...industry.market, positioningPresets: industry.positioningPresets }, src.industry));
  out.push(snippet("market.seasons", "Season calendar", ["market", "public", "season"], industry.seasonCalendar, src.industry));
  out.push(snippet("market.competitors", "Competitors: public summary", ["market", "public", "competitors-public"], industry.competitors.map((c) => ({
    id: c.id, name: c.name, stores: c.stores, marketSharePct: c.marketSharePct, priceIndex: c.priceIndex, positioning: c.positioning, cities: c.cities,
  })), src.industry));
  out.push(snippet("market.regulation", "Industry regulation", ["regulation", "public"], industry.regulation, src.industry));

  // --- model economics (the company's planning view)
  out.push(snippet("model.levers", "Lever parameters and entry modes", ["model", "operations", "financial"], { levers: industry.levers, entryModes: industry.entryModes, positioningPresets: industry.positioningPresets }, src.industry));
  out.push(snippet("model.formulas", "Awareness, online, B2B, margin and model parameters", ["model"], { awareness: industry.awareness, nps: industry.nps, online: industry.online, b2b: industry.b2b, margin: industry.margin, model: industry.model }, src.industry));
  out.push(snippet("model.clamps", "Effect clamps", ["clamps"], industry.clamps, src.industry));
  out.push(snippet("surprises.list", "Surprise list", ["surprise"], industry.surprises, src.industry));

  // --- country (public)
  out.push(snippet("country.macro", "Macro and taxes", ["macro", "public"], { macro: country.macro, taxes: country.taxes }, src.country));
  out.push(snippet("country.labour", "Labour market", ["labour", "public", "people"], country.labour, src.country));
  out.push(snippet("country.regulation", "Country regulation", ["regulation", "public"], country.regulation, src.country));
  out.push(snippet("country.consumer", "Consumer behaviour and seasonality", ["consumer", "public"], { consumer: country.consumer, seasonality: country.seasonality, languages: country.languages }, src.country));
  out.push(snippet("country.cities", "Cities, rent index and retail centres", ["cities", "public"], country.cities, src.country));

  // --- history
  for (const a of country.analogies) out.push(snippet(`analogy.${a.id}`, `Analogy: ${a.entrant}`, ["analogy"], a, src.country));
  for (const b of industry.baseRates) {
    out.push(snippet(`baserate.${b.id}`, `Base rate: ${b.description}`, ["baserate", `reaction:${b.reactionType}`, ...(b.actorTypes ?? []).map((t) => `baserate:${t}`)], b, src.industry));
  }

  // --- action menu (by acting actor type)
  for (const a of industry.actionMenu) {
    out.push(snippet(`actionmenu.${a.id}`, `Action: ${a.label}`, ["actionmenu", ...a.actorTypes.map((t) => `actionmenu:${t}`)], a, src.industry));
  }

  // --- actor records
  const record = (def: ActorDef, origin: string, extraTags: string[] = []) =>
    out.push(snippet(`actor.${def.id}`, `${def.name}`, ["actor", `record:${def.type}`, `actor:${def.id}`, ...(def.agentId ? [`agent:${def.agentId}`] : []), ...extraTags], def, origin));
  for (const d of industry.competitors) record(d, src.industry);
  for (const d of industry.customerSegments) record(d, src.industry);
  for (const d of industry.partnerTypes) record(d, src.industry, ["private-terms"]);
  for (const d of industry.otherActors) record(d, src.industry);
  for (const d of country.stakeholders) record(d, src.country);
  for (const d of company.stakeholders) record(d, src.company, ["internal"]);

  return out;
}

/** The role an agent plays, and the actor it plays when it is one actor's agent. */
export function parseAgentId(agentId: string, ctx: GameContext): { role: RetrieverRole; actorId?: string } {
  const id = agentId.toLowerCase();
  const actors: ActorDef[] = [...ctx.industry.competitors, ...ctx.industry.customerSegments, ...ctx.industry.partnerTypes, ...ctx.industry.otherActors, ...ctx.country.stakeholders];
  const byLength = [...actors].sort((a, b) => b.id.length - a.id.length);
  const own = byLength.find((a) => id === a.id || id.endsWith(`:${a.id}`) || id.endsWith(`/${a.id}`) || id.endsWith(`-${a.id}`) || id.endsWith(`_${a.id}`) || id.endsWith(`.${a.id}`));

  const has = (...ps: string[]) => ps.some((p) => id.startsWith(p));
  if (has("competitor")) return { role: "competitor", actorId: own?.id };
  if (has("customer", "demand")) return { role: "customer" };
  if (has("channel", "partner")) return { role: "partner" };
  if (has("regulator", "public")) return { role: "regulator" };
  if (has("cfo", "finance")) return { role: "cfo" };
  if (has("operations", "coo", "ops")) return { role: "operations" };
  if (has("people", "hr", "sales")) return { role: "people" };
  if (has("environment", "surprise", "macro")) return { role: "environment" };
  if (has("red_team", "redteam", "red-team")) return { role: "red_team" };
  if (has("scribe")) return { role: "scribe" };
  if (has("research", "briefing")) return { role: "research" };
  if (has("analyst", "strategy")) return { role: "analyst" };
  if (has("director", "game_master", "white", "pattern", "scenario", "calibrator")) return { role: "director" };
  if (own) {
    const role: RetrieverRole = own.type === "competitor" ? "competitor" : own.type === "customer" ? "customer" : own.type === "partner" ? "partner" : "regulator";
    return { role, actorId: own.id };
  }
  // Unknown agent: least privilege.
  return { role: "research" };
}

function keywords(world: WorldState): Set<string> {
  const parts: string[] = [world.meta.strategicQuestion, world.environment.season, ...world.environment.regulatory.flags];
  for (const e of world.eventLog.slice(-6)) parts.push(e.title);
  for (const o of world.opportunities) parts.push(o.title);
  for (const m of world.company.strategy.activeMoves) parts.push(m.title);
  const set = new Set<string>();
  for (const p of parts) for (const t of p.toLowerCase().split(/[^a-z0-9]+/)) if (t.length >= 4) set.add(t);
  return set;
}

/**
 * Retriever over a GameContext. `forAgent(agentId, world, k)` returns at most k slices,
 * own record first, then by role priority, then by keyword overlap with the current world.
 */
export function createRetriever(ctx: GameContext): Retriever {
  const all = buildSnippets(ctx);
  const haystack = new Map<string, string>(all.map((s) => [s.id, `${s.title} ${s.tags.join(" ")} ${JSON.stringify(s.content).slice(0, 3000)}`.toLowerCase()]));

  return {
    forAgent(agentId, world, k) {
      const { role, actorId } = parseAgentId(agentId, ctx);
      const policy = ROLE_POLICIES[role];
      const kw = keywords(world);

      const scored: { s: DataSnippet; score: number }[] = [];
      for (const s of all) {
        if (policy.deny?.some((t) => s.tags.includes(t))) continue;
        const idx = policy.allow.findIndex((t) => s.tags.includes(t));
        if (idx < 0) continue;
        // A per-competitor agent sees only its own record, not its rivals'.
        if (role === "competitor" && actorId && s.tags.includes("record:competitor") && !s.tags.includes(`actor:${actorId}`)) continue;
        let score = (policy.allow.length - idx) * 10;
        if (actorId && s.tags.includes(`actor:${actorId}`)) score += 1000;
        const hay = haystack.get(s.id) ?? "";
        let hits = 0;
        for (const t of kw) if (hay.includes(t)) hits++;
        score += Math.min(hits, 5);
        scored.push({ s, score });
      }
      scored.sort((a, b) => b.score - a.score || (a.s.id < b.s.id ? -1 : 1));
      return scored.slice(0, Math.max(0, k)).map((x) => x.s);
    },
  };
}
