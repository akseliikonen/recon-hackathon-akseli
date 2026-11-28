// Country pack, industry pack, company profile + their building blocks.
// (PROMPT §5.1, §5.2, §4.3 lever params, §8 trigger rules, §9 formula params, §10 base rates; U1, U3)
import { z } from "zod";
import {
  ActorPostureSchema,
  ActorTypeSchema,
  AgentGroupSchema,
  ChannelIdSchema,
  EvidenceSchema,
  FactNumberSchema,
  FactStringListSchema,
  FactStringSchema,
  ObjectiveSchema,
  PackMetaSchema,
  SourceRefSchema,
  UnitSchema,
  VisibilityClassSchema,
  factOf,
} from "./common";
import { ActorTriggerSchema, ConditionExprSchema, TriggerRuleSchema } from "./conditions";
import { EffectSchema } from "./effects";

const FactUnitSchema = factOf(UnitSchema);
/** A string fact with an id (capabilities, constraints, goals). */
export const NamedFactSchema = FactStringSchema.extend({ id: z.string() });

// ---------------------------------------------------------------------------
// Actors as data (U3: observes / wants / canDo / triggers)
// ---------------------------------------------------------------------------

/**
 * Data definition of any stakeholder. `incentives` = wants, `actionMenu` = canDo
 * (ids into the industry pack `actionMenu`), `triggers` = what makes it react,
 * `visibility` = what it observes. Adding a new actor = adding data.
 */
export const ActorDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: ActorTypeSchema,
  /** Concrete kind, e.g. "landlord", "union", "discount_retailer", "competition_authority". */
  kind: z.string().optional(),
  group: AgentGroupSchema,
  description: z.string(),
  /** Initial posture. */
  posture: ActorPostureSchema,
  /** e.g. "fast follower on price, slow on new formats". */
  reactionStyle: FactStringSchema,
  incentives: factOf(z.array(ObjectiveSchema)),
  /** e.g. { cash: ..., marketingBudgetQ: ... } in the game currency. */
  resources: z.record(z.string(), FactNumberSchema),
  /** Extra actor KPIs to seed ActorState.kpis. */
  kpis: z.record(z.string(), FactNumberSchema).optional(),
  visibility: VisibilityClassSchema,
  actionMenu: z.array(z.string()),
  triggers: z.array(ActorTriggerSchema),
  /** Agent that plays this actor; defaults by type (competitor, customer_demand, channel_partners, regulator_public, ...). */
  agentId: z.string().optional(),
  /** Relationship with the entering company at start, -1..1. */
  initialRelationship: z.number().min(-1).max(1).optional(),
});

export const CompetitorDefSchema = ActorDefSchema.extend({
  type: z.literal("competitor"),
  revenueAnnual: FactNumberSchema,
  stores: FactNumberSchema,
  marketSharePct: FactNumberSchema,
  /** vs market leader = 1.0 */
  priceIndex: FactNumberSchema,
  positioning: FactStringSchema,
  /** 0..1, feeds competitorPressure. */
  aggressiveness: FactUnitSchema,
  /** 0..1 local/assortment overlap with the entering company, feeds competitorPressure. */
  overlap: FactUnitSchema,
  openingsPerYear: FactNumberSchema.optional(),
  /** City ids (country pack) where it is present. */
  cities: FactStringListSchema.optional(),
  homeCountry: FactStringSchema.optional(),
});

export const CustomerSegmentDefSchema = ActorDefSchema.extend({
  type: z.literal("customer"),
  /** Share of market demand, percent. */
  demandSharePct: FactNumberSchema,
  /** Multiplier on the pack price elasticity (1 = average). */
  priceSensitivity: FactNumberSchema,
  /** 0..1 propensity to switch to a new entrant. */
  switchingPropensity: FactUnitSchema,
  /** Relative channel preference weights. */
  channelPreference: z.partialRecord(ChannelIdSchema, z.number()).optional(),
  /** seasonId → demand multiplier. */
  seasonalDemand: z.record(z.string(), z.number()).optional(),
});

export const PartnerDefSchema = ActorDefSchema.extend({
  type: z.literal("partner"),
  /** 0..1 bargaining power over the company. */
  leverage: FactUnitSchema,
  /** 0..1 how dependent the company is on this partner type. */
  dependency: FactUnitSchema,
});

/** An entry in the "canDo" menu; effect templates give mocks plausible default magnitudes. */
export const EffectTemplateSchema = EffectSchema.extend({
  /**
   * Path may contain tokens: `$self` (acting actor id), `$company` (meta.companyId).
   * If `range` is set, mocks sample the value within it (value = typical).
   */
  range: z.tuple([z.number(), z.number()]).optional(),
});

export const ActionDefSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  actorTypes: z.array(ActorTypeSchema).min(1),
  /** Reaction type used to look up base rates (calibrator, mocks). */
  reactionType: z.string(),
  visibility: z.enum(["public", "private"]),
  effects: z.array(EffectTemplateSchema),
});

// ---------------------------------------------------------------------------
// Industry pack building blocks
// ---------------------------------------------------------------------------

/** PROMPT §4.2 clamps: limits per path pattern (`*` = any segment). */
export const ClampRuleSchema = z.object({
  path: z.string(),
  /** Max |change| a SINGLE effect may cause, absolute units (applied per effect, not summed per round). */
  maxAbsDeltaPerRound: z.number().min(0).optional(),
  /** Max |change| a SINGLE effect may cause relative to the current value, e.g. 0.15 = ±15% (per effect). */
  maxRelDeltaPerRound: z.number().min(0).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  notes: z.string().optional(),
});

/** PROMPT §5.1/§10 base rates, e.g. P(incumbent matches a price cut within 1 quarter) = 0.6. */
export const BaseRateSchema = z.object({
  id: z.string(),
  /** Matches ActionDef.reactionType / ReactionOption.reactionType. */
  reactionType: z.string(),
  description: z.string(),
  rate: FactUnitSchema,
  withinQuarters: z.number().int().min(1).optional(),
  actorTypes: z.array(ActorTypeSchema).optional(),
  evidence: z.array(EvidenceSchema).optional(),
});

/** PROMPT §5.1 surprise list. Rolled with the "surprise" RNG stream (common random numbers). */
export const SurpriseDefSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.enum(["macro", "competitor", "regulatory", "supply", "weather", "demand", "labour", "media", "other"]),
  /** Chance per round, 0..1 (not shown to users as a forecast). */
  chancePerRound: FactUnitSchema,
  /** Only rolled in these season ids (omitted = any season). */
  seasons: z.array(z.string()).optional(),
  /** Only rolled while this holds. */
  condition: ConditionExprSchema.optional(),
  effects: z.array(EffectSchema),
  severity: z.literal([1, 2, 3]),
  oncePerGame: z.boolean().optional(),
  evidence: z.array(EvidenceSchema).optional(),
});

/** Season calendar entry; `seasonId` is a generic label (the engine never hard-codes seasons). */
export const SeasonEntrySchema = z.object({
  quarter: z.literal([1, 2, 3, 4]),
  seasonId: z.string(),
  label: z.string(),
  seasonFactor: FactNumberSchema,
  isPeak: z.boolean(),
});

/** Phase 1 entry modes as data (greenfield, acquisition, JV, online-first, franchise, ...). */
export const EntryModeDefSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  /** Multiplier on capexPerStore. */
  capexMult: FactNumberSchema,
  /** Quarters from decision to first opening. */
  leadTimeQ: FactNumberSchema,
  /** Share of store revenue booked by the company, percent (100 = own stores). */
  revenueSharePct: FactNumberSchema,
  /** Gross-margin delta in points vs own stores. */
  gmDeltaPct: FactNumberSchema,
  /** Management load in company bandwidth units while the entry runs. */
  managementLoad: FactNumberSchema,
  /** One-off cost (acquisition price, JV fee), game currency. */
  upfrontCost: FactNumberSchema.optional(),
  /** Stores taken over at once (acquisition). */
  storesAcquired: FactNumberSchema.optional(),
  defaultChannels: z.array(ChannelIdSchema).optional(),
});

/** Phase 1 positioning presets (price fighter / at-par / premium ...). */
export const PositioningPresetSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  priceIndex: FactNumberSchema,
  gmDeltaPct: FactNumberSchema,
});

export const RegulationItemSchema = z.object({
  id: z.string(),
  area: z.enum(["permits", "consumer_protection", "language", "competition", "labour", "tax", "environment", "product", "other"]),
  title: z.string(),
  description: FactStringSchema,
  /** Regulatory flag this item relates to (environment.regulatory.flags). */
  flag: z.string().optional(),
});

/** PROMPT §4.3 / §9 lever parameters (target market). Money in the pack currency. */
export const LeverParamsSchema = z.object({
  /** rampFactor by store age in quarters, e.g. [0.4, 0.65, 0.85, 1.0]; last value holds after. */
  rampCurve: factOf(z.array(z.number()).min(1)),
  matureRevenuePerStoreQ: FactNumberSchema,
  /**
   * Non-staff opex per store per quarter (rent, utilities, store running costs), EXCLUDING staff.
   * Staff cost = staff × staffCostPerHeadQ × operating.wageMult, and
   * opexQ = stores × opexPerStoreQ (× costMult, rent part × rentIndex) + staff cost
   *       + countryHqFixedCostQ + marketingQ + temporary costs (extraCostsQ).
   */
  opexPerStoreQ: FactNumberSchema,
  /** Share of opexPerStoreQ that is rent (scaled by the city rentIndex), 0..1. */
  rentShareOfOpex: FactUnitSchema,
  capexPerStore: FactNumberSchema,
  /** Store opens ≥ this many quarters after the decision (U7). */
  openingLeadTimeQ: FactNumberSchema,
  staffPerStore: FactNumberSchema,
  hqStaff: FactNumberSchema,
  countryHqFixedCostQ: FactNumberSchema,
  /** Fully loaded staff cost per head per quarter at wageMult = 1 (the staff-cost base). */
  staffCostPerHeadQ: FactNumberSchema,
  /** competitiveness ∝ (1/priceIndex)^priceElasticity. */
  priceElasticity: FactNumberSchema,
  /** One-off cost per store closed (exit lever). */
  closeStoreCost: FactNumberSchema,
  /** Price per store for acquiring a local chain (partnership lever). */
  acquisitionCostPerStore: FactNumberSchema,
  /** Local DC/warehouse (capacity/operations lever). */
  dcCapex: FactNumberSchema,
  dcOpexQ: FactNumberSchema,
  dcCapacityStores: FactNumberSchema,
});

export const AwarenessParamsSchema = z.object({
  initial: FactUnitSchema,
  /** awareness(t+1) = awareness × (1 − decayPerQ) + marketingResponse(marketingQ). */
  decayPerQ: FactUnitSchema,
  /** marketingResponse = maxGainPerQ × (1 − exp(−marketingQ / saturationSpendQ)). */
  maxGainPerQ: FactUnitSchema,
  saturationSpendQ: FactNumberSchema,
  /** awarenessEffect(a) = effectMin + (effectMax − effectMin) × a. */
  effectMin: FactNumberSchema,
  effectMax: FactNumberSchema,
});

export const NpsParamsSchema = z.object({
  initial: FactNumberSchema,
  /** npsEffect = 1 + sensitivity × nps / 100. */
  sensitivity: FactNumberSchema,
});

export const OnlineParamsSchema = z.object({
  /** Online revenue as a fraction of store revenue at full awareness with e-commerce on. */
  shareParam: FactNumberSchema,
  /** Multiplier on online revenue when click & collect is on. */
  clickCollectUplift: FactNumberSchema,
  /** Multiplier on online revenue when marketplaces are on. */
  marketplaceUplift: FactNumberSchema,
  /** Online-only revenue per quarter before any store exists (online-first entry). */
  baseRevenueQ: FactNumberSchema,
  marginDeltaPct: FactNumberSchema,
});

export const B2bParamsSchema = z.object({
  revenuePerStoreQ: FactNumberSchema,
  rampQuarters: FactNumberSchema,
  marginDeltaPct: FactNumberSchema,
});

export const MarginParamsSchema = z.object({
  baseGmPct: FactNumberSchema,
  /** GM points lost per 0.01 price index below 1.0 (grossMargin priceCutEffect). */
  priceCutGmSensitivity: FactNumberSchema,
  /** Cap in gross-margin POINTS that private label / services can add (bounds operating.privateLabelPct). */
  maxPrivateLabelPct: FactNumberSchema,
});

const PostureWeightsSchema = z.object({
  passive: z.number(),
  watchful: z.number(),
  defensive: z.number(),
  aggressive: z.number(),
  cooperative: z.number(),
});

/** Remaining §9 model parameters. */
export const ModelParamsSchema = z.object({
  competitivenessMin: FactNumberSchema,
  competitivenessMax: FactNumberSchema,
  /** competitorPressure = Σ (postureWeight × aggressiveness × overlap) over competitors. */
  pressureWeights: factOf(PostureWeightsSchema),
  /** Cap on total competitorPressure (keeps 1 − pressure > 0). */
  maxCompetitorPressure: FactUnitSchema,
  /** macroFactor = 1 + consumerConfidence × (confidence − baseline) − interestRate × (rate − baseline), clamped 0.5..1.5 (sensitivities are per index point / per rate point, no /100). */
  macroSensitivity: z.object({
    consumerConfidence: FactNumberSchema,
    interestRate: FactNumberSchema,
  }),
  /** Management load (company bandwidth units). */
  managementLoad: z.object({
    perStoreOpening: FactNumberSchema,
    perActiveMove: FactNumberSchema,
    entryBase: FactNumberSchema,
  }),
  /** Home-market revenue penalty in percent per 0.1 strain above 1.0. */
  strainPenaltyPctPerTenth: FactNumberSchema,
});

export const IndustryPackSchema = z.object({
  meta: PackMetaSchema,
  industryId: z.string(),
  countryCode: z.string(),
  name: z.string(),
  description: z.string(),
  /** ISO currency code of all money values in this pack. */
  currency: z.string(),
  market: z.object({
    sizeAnnual: FactNumberSchema,
    growthPctYoY: FactNumberSchema,
    /** Price level of the market vs leader, 1.0 = leader. */
    priceLevelIndex: FactNumberSchema,
    concentration: FactStringSchema,
    onlineSharePct: FactNumberSchema,
  }),
  competitors: z.array(CompetitorDefSchema),
  customerSegments: z.array(CustomerSegmentDefSchema),
  partnerTypes: z.array(PartnerDefSchema),
  /** Industry-specific regulators, associations, aggregate actors. */
  otherActors: z.array(ActorDefSchema),
  regulation: z.array(RegulationItemSchema),
  levers: LeverParamsSchema,
  awareness: AwarenessParamsSchema,
  nps: NpsParamsSchema,
  online: OnlineParamsSchema,
  b2b: B2bParamsSchema,
  margin: MarginParamsSchema,
  model: ModelParamsSchema,
  entryModes: z.array(EntryModeDefSchema).min(1),
  positioningPresets: z.array(PositioningPresetSchema).min(1),
  clamps: z.array(ClampRuleSchema),
  baseRates: z.array(BaseRateSchema),
  triggerRules: z.array(TriggerRuleSchema),
  surprises: z.array(SurpriseDefSchema),
  /** Exactly one entry per quarter 1–4. */
  seasonCalendar: z
    .array(SeasonEntrySchema)
    .length(4)
    .superRefine((entries, ctx) => {
      const seen = new Set<number>();
      entries.forEach((e, i) => {
        if (seen.has(e.quarter)) {
          ctx.addIssue({ code: "custom", path: [i, "quarter"], message: `Duplicate quarter ${e.quarter}; each of 1–4 must appear once` });
        }
        seen.add(e.quarter);
      });
    }),
  actionMenu: z.array(ActionDefSchema),
  sources: z.array(SourceRefSchema),
});

// ---------------------------------------------------------------------------
// Country pack
// ---------------------------------------------------------------------------

export const CityDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  region: z.string(),
  population: FactNumberSchema,
  retailCentres: FactStringListSchema,
  /** 1.0 = national average rent. */
  rentIndex: FactNumberSchema,
  catchmentPopulation: FactNumberSchema.optional(),
});

/** Previous foreign market entries ("analogies"). */
export const AnalogySchema = z.object({
  id: z.string(),
  entrant: z.string(),
  origin: FactStringSchema,
  sector: z.string(),
  year: FactNumberSchema,
  entryMode: FactStringSchema,
  whatHappened: FactStringSchema,
  incumbentReaction: FactStringSchema,
  outcome: factOf(z.enum(["success", "mixed", "failure", "unknown"])),
  lessons: FactStringListSchema,
  /** Base rates (industry packs) this analogy informs. */
  baseRateIds: z.array(z.string()).optional(),
});

export const CountryPackSchema = z.object({
  meta: PackMetaSchema,
  countryCode: z.string(),
  name: z.string(),
  /** ISO currency code. */
  currency: z.string(),
  languages: FactStringListSchema,
  macro: z.object({
    gdp: FactNumberSchema,
    gdpGrowthPct: FactNumberSchema,
    inflationPct: FactNumberSchema,
    interestRatePct: FactNumberSchema,
    /** Index; the baseline used by the macroFactor. */
    consumerConfidence: FactNumberSchema,
    unemploymentPct: FactNumberSchema.optional(),
  }),
  taxes: z.object({
    vatPct: FactNumberSchema,
    corporateTaxPct: FactNumberSchema,
    notes: FactStringSchema.optional(),
  }),
  labour: z.object({
    collectiveAgreements: FactStringListSchema,
    typicalMonthlyWage: FactNumberSchema,
    /** Employer side costs on top of wages, percent. */
    employerCostPct: FactNumberSchema,
    holidayPay: FactStringSchema,
    notes: FactStringSchema.optional(),
  }),
  regulation: z.array(RegulationItemSchema),
  consumer: z.object({
    traits: FactStringListSchema,
    onlineShoppingPct: FactNumberSchema,
    paymentPreferences: FactStringListSchema.optional(),
  }),
  seasonality: FactStringSchema,
  cities: z.array(CityDefSchema).min(1),
  media: z.object({
    outlets: FactStringListSchema,
    baselineSentiment: FactNumberSchema.optional(),
  }),
  trustedSources: z.array(SourceRefSchema),
  analogies: z.array(AnalogySchema),
  /** Authorities, unions, media, public opinion. */
  stakeholders: z.array(ActorDefSchema),
});

// ---------------------------------------------------------------------------
// Company profile
// ---------------------------------------------------------------------------

export const InternalPrioritySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  /** Capex the priority claims per year (competes with the entry). */
  capexClaimAnnual: FactNumberSchema.optional(),
  /** Management load in bandwidth units. */
  managementLoad: FactNumberSchema,
  deadline: z.string().optional(),
});

export const CompanyProfileSchema = z.object({
  meta: PackMetaSchema,
  identity: z.object({
    name: z.string(),
    hq: FactStringSchema,
    /** ISO country code. */
    homeCountry: FactStringSchema,
    founded: FactNumberSchema,
    ownership: FactStringSchema,
    description: FactStringSchema,
    industryIds: z.array(z.string()).optional(),
  }),
  /** ISO currency code of the money values in this profile. */
  currency: z.string(),
  /** currency code → game-currency units per 1 unit of `currency` (omitted = same currency). */
  fxRates: z.record(z.string(), z.number()).optional(),
  homeMarkets: z
    .array(
      z.object({
        countryCode: z.string(),
        name: z.string(),
        stores: FactNumberSchema,
        revenueSharePct: FactNumberSchema.optional(),
        notes: z.string().optional(),
      }),
    )
    .min(1),
  financials: z.object({
    revenueAnnual: FactNumberSchema,
    revenueGrowthPct: FactNumberSchema,
    grossMarginPct: FactNumberSchema,
    ebitAnnual: FactNumberSchema,
    cash: FactNumberSchema,
    debtCapacity: FactNumberSchema,
    outlook: FactStringSchema.optional(),
    fiscalYear: z.string().optional(),
  }),
  storeEconomics: z.object({
    revenuePerStoreAnnual: FactNumberSchema,
    staffPerStore: FactNumberSchema,
    capexPerStore: FactNumberSchema,
    /** Non-staff opex per store per year, EXCLUDING staff (same basis as industry levers.opexPerStoreQ). */
    opexPerStoreAnnual: FactNumberSchema,
  }),
  employees: FactNumberSchema,
  /** Descriptive channel list, e.g. ["stores", "e-commerce", "mail order"]. */
  channels: FactStringListSchema,
  /** Channels the engine knows, active in the home markets. */
  channelIds: z.array(ChannelIdSchema),
  assortment: z.object({
    categories: FactStringListSchema,
    /** Private-label share of the assortment in % (informational; not GM points). */
    privateLabelPct: FactNumberSchema.optional(),
    services: FactStringListSchema.optional(),
  }),
  capabilities: z.array(NamedFactSchema),
  constraints: z.array(NamedFactSchema),
  strategicGoals: z.array(NamedFactSchema),
  riskAppetite: factOf(z.enum(["low", "medium", "high"])),
  /** Internal priorities that compete for capital/management (→ homeMarketStrain). */
  internalPriorities: z.array(InternalPrioritySchema),
  management: z.object({
    /** Total management bandwidth in load units (homeMarketStrain denominator). */
    bandwidth: FactNumberSchema,
    /** Capex per quarter the organisation can absorb without strain. */
    capexCapacityQ: FactNumberSchema,
  }),
  logistics: z.object({
    nearestDc: FactStringSchema,
    dcCapacityStores: FactNumberSchema,
    /** Spare capacity for new-market stores served from existing DCs. */
    spareCapacityStores: FactNumberSchema,
  }),
  /** PROMPT §2 Phase 1 defaults (shown as editable assumptions). */
  entryDefaults: z.object({
    supplyChain: FactStringSchema,
    brand: FactStringSchema,
    staffing: FactStringSchema,
    marketingPctOfRevenue: FactNumberSchema,
    assortmentOverlapPct: FactNumberSchema,
    management: FactStringSchema,
    /** Default year-1 capex envelope for the entry. */
    entryBudget: FactNumberSchema,
  }),
  /** Internal stakeholders (CFO, operations, people, sales ...) as actors. */
  stakeholders: z.array(ActorDefSchema),
  /** U1 default primary strategic question. */
  defaultStrategicQuestion: z.string().optional(),
  sources: z.array(SourceRefSchema),
});
