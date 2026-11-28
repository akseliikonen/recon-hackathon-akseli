// Shapes shared by the orchestrator, the API and the UI. (PROMPT §2 Phase 1/3, §11; U8, U11)
import { z } from "zod";
import { AssumptionSchema, ConfidenceSchema } from "./common";
import { LeverActionSchema, MoveSchema } from "./move";
import { AgentTraceStepSchema, AnalystOpportunitySchema, BriefingSchema } from "./agents";
import {
  FutureWorldSchema,
  GameTreeSchema,
  ReactionTreeSchema,
  TrajectoryStatsSchema,
  TreeNodeSchema,
} from "./futures";
import { CompanyProfileSchema, CountryPackSchema, IndustryPackSchema } from "./packs";
import { FeedbackKindSchema, LeadershipBeliefStateSchema, LearningResultSchema, OrgSourceSchema, ThemeSchema } from "../learning/schemas";
import { KpisSchema, MechanismSchema, OpportunitySchema, TripwireSchema, WorldStateSchema } from "./world";

/**
 * Interface contract: which company/country/industry a request is about.
 * Carries a .refine check (companyId or companyJson). Request body schemas must NEST it
 * (`{ context: GameContextRefSchema, ... }`, as every POST body after game/new does), not
 * extend it or spread `.shape` — spreading the shape silently drops the check.
 */
export const GameContextRefSchema = z
  .object({
    companyId: z.string().optional(),
    /** Uploaded company JSON (validated with CompanyProfileSchema by resolveContext). */
    companyJson: z.unknown().optional(),
    countryCode: z.string(),
    industryId: z.string(),
  })
  .refine((r) => r.companyId !== undefined || r.companyJson !== undefined, {
    message: "Either companyId or companyJson is required",
  });

/** PROMPT §2 Phase 1: one key entry decision with presets + custom text. */
export const EntryDecisionSchema = z.object({
  id: z.enum(["entry_mode", "footprint", "positioning", "channels", "budget_pace"]),
  label: z.string(),
  description: z.string(),
  required: z.boolean(),
  allowCustom: z.boolean(),
  /** True = several options may be combined (e.g. channels, cities). */
  multi: z.boolean(),
  options: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      description: z.string(),
      actions: z.array(LeverActionSchema),
      assumptions: z.array(AssumptionSchema).optional(),
    }),
  ),
});

export const EntryOptionsSchema = z.object({
  decisions: z.array(EntryDecisionSchema),
  /** Editable defaults (supply chain, brand, staffing, marketing, assortment, management). */
  defaults: z.array(AssumptionSchema),
});

/** U11: POST /api/round/run (and /api/round/more) response. */
export const RoundResultSchema = z.object({
  worlds: z.array(FutureWorldSchema).min(1),
  mechanisms: z.array(MechanismSchema),
  trajectoryStats: TrajectoryStatsSchema,
  reactionTree: ReactionTreeSchema,
  agentTrace: z.array(AgentTraceStepSchema),
  warnings: z.array(z.string()),
  /** PROMPT_UPDATE_2: every candidate future the Director built (cache for profile comparisons). */
  candidates: z.array(FutureWorldSchema).optional(),
  /** PROMPT_UPDATE_2: Strategic Learning layer output for the active leadership profile. */
  learning: LearningResultSchema.optional(),
});

/** PROMPT §2 Phase 3 + U8: compare section of the report. */
export const CompareSchema = z.object({
  paths: z.array(
    z.object({
      leafId: z.string(),
      label: z.string(),
      pathPlausibility: z.number().min(0).max(1),
      series: z.array(z.object({ round: z.number().int(), quarterLabel: z.string(), kpis: KpisSchema.partial() })),
      brokeAt: z.object({ nodeId: z.string(), round: z.number().int(), reason: z.string() }).optional(),
      strengthen: z.array(z.string()),
      /** U8 robustness: how well the path holds up in its Critical Risk worlds, 0..1. */
      robustness: z.number().min(0).max(1).optional(),
    }),
  ),
  /** Leaf ids ranked by robustness (U8), best first. */
  ranking: z.array(z.string()),
  /** U6 counterfactuals: "what this decision changed". */
  whatChanged: z.array(z.string()),
});

/** PROMPT §2 Phase 3 + U8 memo. */
export const MemoSchema = z.object({
  plans: z.array(z.object({ leafId: z.string(), title: z.string(), summary: z.string(), actions: z.array(z.string()) })),
  contingencies: z.array(z.object({ trigger: z.string(), response: z.string(), worldId: z.string().optional() })),
  decisionPoints: z.array(
    z.object({ nodeId: z.string(), round: z.number().int(), question: z.string(), options: z.array(z.string()) }),
  ),
  risks: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      severity: z.literal([1, 2, 3]),
      mechanismIds: z.array(z.string()).optional(),
      confidence: ConfidenceSchema.optional(),
    }),
  ),
  signalsToWatch: z.array(TripwireSchema),
  /** U8: owner, value, which simulations broke it (Assumption.brokenIn). */
  assumptionRegister: z.array(AssumptionSchema),
  /** "Proceed with strategy A. If signal X emerges, switch to strategy B. If threshold Y is breached, …" */
  conditionalStrategy: z.string(),
});

export const ReportSchema = z.object({
  compare: CompareSchema,
  memo: MemoSchema,
  markdown: z.string(),
});

// ---------------------------------------------------------------------------
// HTTP API (PROMPT §11 as amended by U11): request bodies and the response shapes the UI relies on.
// Every POST body after game/new nests the game context: `{ context: GameContextRefSchema, ... }`.
// ---------------------------------------------------------------------------

/** The resolved packs a game runs on (output of resolveContext). */
export const GameContextSchema = z.object({
  company: CompanyProfileSchema,
  country: CountryPackSchema,
  industry: IndustryPackSchema,
});

/** Number of facts per confidence level in a pack. */
export const ConfidenceCountsSchema = z.record(ConfidenceSchema, z.number().int().min(0));

export const CatalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  label: z.enum(["curated", "ai_generated_draft"]),
  version: z.string(),
  /** ISO date. */
  updatedAt: z.string(),
  description: z.string().optional(),
  confidence: ConfidenceCountsSchema.optional(),
});

export const CatalogCompanySchema = CatalogEntrySchema.extend({
  homeCountry: z.string().optional(),
  summary: z.string().optional(),
  defaultStrategicQuestion: z.string().optional(),
});

export const CatalogCountrySchema = CatalogEntrySchema.extend({
  countryCode: z.string(),
  currency: z.string().optional(),
  industries: z.array(CatalogEntrySchema.extend({ industryId: z.string() })),
});

/** GET /api/catalog */
export const CatalogSchema = z.object({
  companies: z.array(CatalogCompanySchema),
  countries: z.array(CatalogCountrySchema),
});

/** Size limits for free text on public endpoints (the whole body is capped separately by the router). */
export const API_LIMITS = { strategicQuestion: 500, moveText: 2000, seed: 64, id: 200, pathLeafIds: 100, worlds: 20 } as const;

const SeedSchema = z.union([z.number(), z.string().max(API_LIMITS.seed)]);
const IdSchema = z.string().max(API_LIMITS.id);

/** POST /api/game/new */
export const NewGameRequestSchema = z.object({
  context: GameContextRefSchema,
  seed: SeedSchema.optional(),
  /** U1: stored in meta.strategicQuestion. */
  strategicQuestion: z.string().max(API_LIMITS.strategicQuestion).optional(),
});

export const NewGameResultSchema = z.object({
  /** Root node = World State 0. */
  tree: GameTreeSchema,
  briefing: BriefingSchema,
  /** The resolved packs behind World State 0 (the Briefing inspector renders facts from it). */
  context: GameContextSchema,
});

/** POST /api/game/entry-options */
export const EntryOptionsRequestSchema = z.object({ state: WorldStateSchema, context: GameContextRefSchema });

/** POST /api/game/preview: live year-1 capex/cash preview for the entry setup screen. */
export const EntryPreviewRequestSchema = z.object({
  state: WorldStateSchema,
  move: MoveSchema,
  context: GameContextRefSchema,
});

export const EntryPreviewQuarterSchema = z.object({
  quarterLabel: z.string(),
  /** Stores trading during the quarter. */
  storesOpen: z.number(),
  /** Stores that open as the quarter closes (they trade from the next quarter). */
  storesOpening: z.number(),
  capex: z.number(),
  revenue: z.number(),
  ebit: z.number(),
  /** Cash at the end of the quarter. */
  cashEnd: z.number(),
});

export const EntryPreviewSchema = z.object({
  quarters: z.array(EntryPreviewQuarterSchema),
  totals: z.object({
    capexYear1: z.number(),
    /** The year-1 capex envelope chosen in "Budget & pace" (a budget line, not cash). */
    capexEnvelope: z.number().optional(),
    /** state.company.kpis.cash before the move. */
    cashStart: z.number(),
    cashEndYear1: z.number(),
    /** Lowest end-of-quarter cash in year 1. */
    cashLow: z.number(),
    storesEndYear1: z.number(),
    revenueYear1: z.number(),
    ebitYear1: z.number(),
    /** 0..1.5; > 1 = the home market slips. */
    peakHomeMarketStrain: z.number(),
  }),
  /** Feasibility warnings; never blocking. */
  warnings: z.array(z.string()),
  assumptions: z.array(AssumptionSchema),
});

/** POST /api/move/parse */
export const ParseMoveRequestSchema = z.object({
  state: WorldStateSchema,
  text: z.string().min(1, "text must not be empty").max(API_LIMITS.moveText),
  context: GameContextRefSchema,
});

export const ParseMoveResultSchema = z.object({
  move: MoveSchema,
  /** "I understood this as: ..." */
  interpretation: z.string(),
  warnings: z.array(z.string()),
  /** U2: listed for the user instead of silently invented. */
  requiredAssumptions: z.array(AssumptionSchema),
});

/** POST /api/move/suggest */
export const SuggestMovesRequestSchema = z.object({ state: WorldStateSchema, context: GameContextRefSchema });

export const SuggestMovesResultSchema = z.object({
  moves: z.array(MoveSchema),
  opportunities: z.array(z.union([OpportunitySchema, AnalystOpportunitySchema])),
});

/** POST /api/round/run */
export const RunRoundRequestSchema = z.object({
  node: TreeNodeSchema,
  move: MoveSchema,
  context: GameContextRefSchema,
  /** PROMPT_UPDATE_2 §20: leadership profile id from the org knowledge fixture. */
  profileId: IdSchema.optional(),
  /** Session-updated Leadership Belief State (§15); overrides the profile's stored one. */
  belief: LeadershipBeliefStateSchema.optional(),
});

/** POST /api/learning/profiles */
export const LearningProfilesRequestSchema = z.object({ context: GameContextRefSchema });
export const LearningProfilesResultSchema = z.object({
  notice: z.string(),
  sources: z.array(OrgSourceSchema),
  profiles: z.array(z.object({ id: z.string(), name: z.string(), description: z.string(), belief: LeadershipBeliefStateSchema })),
  preparedPlans: z.array(z.object({ id: z.string(), title: z.string(), summary: z.string(), sourceIds: z.array(z.string()), selections: z.record(z.string(), z.string()) })).optional(),
});

/** POST /api/learning/analyze: re-run only the AI Analyst on a cached candidate pool (§20 controlled comparison). */
export const LearningAnalyzeRequestSchema = z.object({
  node: TreeNodeSchema,
  move: MoveSchema,
  candidates: z.array(FutureWorldSchema).min(1).max(API_LIMITS.worlds),
  reactionTree: ReactionTreeSchema,
  context: GameContextRefSchema,
  profileId: IdSchema.optional(),
  belief: LeadershipBeliefStateSchema.optional(),
});

/** POST /api/learning/feedback (§15). */
export const LearningFeedbackRequestSchema = z.object({
  belief: LeadershipBeliefStateSchema,
  insight: z.object({ id: IdSchema, title: z.string().max(500), themes: z.array(ThemeSchema), suggestedResearchQuestion: z.string().max(1000) }),
  kind: z.union([FeedbackKindSchema, z.literal("shown")]),
  nodeId: IdSchema.optional(),
  context: GameContextRefSchema,
});

/** POST /api/round/more: re-sample from the same reaction tree. */
export const MoreFuturesRequestSchema = RunRoundRequestSchema.extend({
  reactionTree: ReactionTreeSchema,
  resampleSeed: SeedSchema.optional(),
});

/** POST /api/round/choose */
export const ChooseWorldRequestSchema = z.object({
  tree: GameTreeSchema,
  nodeId: IdSchema,
  move: MoveSchema,
  worlds: z.array(FutureWorldSchema).min(1).max(API_LIMITS.worlds),
  /** "worst" = the Critical Risk world. */
  worldId: IdSchema,
  context: GameContextRefSchema,
});

export const ChooseWorldResultSchema = z.object({
  /** The tree with the new child added. */
  tree: GameTreeSchema,
  childNode: TreeNodeSchema,
  opportunities: z.array(OpportunitySchema),
  suggestedMoves: z.array(MoveSchema),
});

/** POST /api/report */
export const ReportRequestSchema = z.object({
  tree: GameTreeSchema,
  pathLeafIds: z.array(IdSchema).min(1, "pathLeafIds must name at least one leaf").max(API_LIMITS.pathLeafIds),
  context: GameContextRefSchema,
});

/** Error body of every non-2xx response. */
export const ApiErrorBodySchema = z.object({ error: z.string(), details: z.unknown().optional() });
