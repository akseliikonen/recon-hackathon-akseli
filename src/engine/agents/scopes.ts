// Agent scopes: the effect path patterns each agent may propose (PROMPT §6 "May change").
// Syntax: world/paths.ts scope patterns (trailing "*" = rest of the path, `$self` = actor played).
//
// Binding rulings:
// - Derived KPIs (revenue, EBIT, cash, share, staff, homeMarketStrain) are never in a scope:
//   agents act through company.operating.* modifiers, actor fields, market.priceLevelIndex and
//   environment fields. Writable company stock KPIs: priceIndex, awareness, nps.
// - company.strategy.* is written by player moves only, never by an LLM department.
// - company.operating.marketingQ / financingQ / acquisitionsQ / logisticsCapacityStores are
//   company-only: internal departments may touch them, external agents never.
import type { AgentRole } from "./types";

/** An actor's own observable fields (memo excluded: the Scribe owns memos). */
const SELF = ["actors.$self.kpis.*", "actors.$self.resources.*", "actors.$self.posture", "actors.$self.relationship"];

export const AGENT_SCOPES: Record<AgentRole, readonly string[]> = {
  // White cell / advisors: no direct edits (they compose, select, parse or write memory).
  director: [],
  briefing: [],
  analyst: [],
  red_team: [],
  scribe: [],
  // Red cell.
  competitor: [...SELF, "market.priceLevelIndex", "market.shares.$self"],
  // Green cell.
  customer_demand: [...SELF, "company.kpis.awareness", "company.kpis.nps", "company.operating.demandMult"],
  channel_partners: [
    ...SELF,
    "company.operating.costMult",
    "company.operating.termsSqueezePct",
    "company.operating.serviceLevel",
    "company.operating.extraCostsQ",
  ],
  regulator_public: [
    ...SELF,
    "environment.regulatory.flags",
    "environment.media.sentiment",
    "environment.media.topStories",
    "company.operating.costMult",
    "company.operating.extraCostsQ",
    "company.operating.wageMult",
  ],
  // Blue internal (the company's own departments; company-side for consistency checks).
  cfo: [...SELF, "company.flags", "company.operating.marketingQ", "company.operating.extraCostsQ"],
  operations: [
    ...SELF,
    "company.operating.serviceLevel",
    "company.operating.logisticsCapacityStores",
    "company.operating.extraCostsQ",
    "company.operating.managementLoad",
    "company.homeKpis.rolloutPace",
  ],
  // Incentive-driven sales behaviour (U3) needs priceIndex + demandMult (push_volume_discounts).
  people: [
    ...SELF,
    "company.operating.wageMult",
    "company.operating.staffingGapPct",
    "company.operating.serviceLevel",
    "company.operating.demandMult",
    "company.kpis.nps",
    "company.kpis.priceIndex",
  ],
  // White cell: macro drift + emergent surprises.
  environment: [
    "environment.macro.*",
    "environment.regulatory.flags",
    "environment.media.*",
    "market.growthPctYoY",
    "market.sizeQ",
    "market.priceLevelIndex",
    "actors.*.posture",
    "actors.*.kpis.*",
    "company.operating.demandMult",
    "company.operating.costMult",
    "company.operating.serviceLevel",
    "company.operating.termsSqueezePct",
    "company.operating.extraCostsQ",
  ],
};

/** Environment macro drift may only move macro variables. */
export const MACRO_DRIFT_SCOPE: readonly string[] = ["environment.macro.*"];

/** Paths only the company (player or an internal department) may write. */
export const COMPANY_ONLY_PATHS: readonly string[] = [
  "company.strategy.*",
  "company.operating.marketingQ",
  "company.operating.financingQ",
  "company.operating.acquisitionsQ",
  "company.operating.logisticsCapacityStores",
];
