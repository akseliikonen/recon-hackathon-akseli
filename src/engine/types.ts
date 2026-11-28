/**
 * Core types. Data types are `z.infer` of the schemas in schemas.ts (one per `<Name>Schema`);
 * the rest are non-data TS types (contexts, provider interfaces, env).
 */
import type { z } from "zod";
import type * as S from "./schemas";

export type { ConditionExpr, Comparator, ConditionValue } from "./schemas";

// --- common --------------------------------------------------------------
export type Confidence = z.infer<typeof S.ConfidenceSchema>;
export type Provenance = z.infer<typeof S.ProvenanceSchema>;
/** U1: every researched/user fact carries confidence + provenance. */
export type Fact<T> = {
  value: T;
  confidence: Confidence;
  provenance: Provenance;
  source?: string;
  asOf?: string;
  notes?: string;
};
export type Evidence = z.infer<typeof S.EvidenceSchema>;
export type Scalar = z.infer<typeof S.ScalarSchema>;
export type Assumption = z.infer<typeof S.AssumptionSchema>;
export type PackMeta = z.infer<typeof S.PackMetaSchema>;
export type SourceRef = z.infer<typeof S.SourceRefSchema>;
export type ActorPosture = z.infer<typeof S.ActorPostureSchema>;
export type MovePosture = z.infer<typeof S.MovePostureSchema>;
export type ActorType = z.infer<typeof S.ActorTypeSchema>;
export type AgentGroup = z.infer<typeof S.AgentGroupSchema>;
export type VisibilityClass = z.infer<typeof S.VisibilityClassSchema>;
export type Phase = z.infer<typeof S.PhaseSchema>;
export type ChannelId = z.infer<typeof S.ChannelIdSchema>;
export type Plausibility = z.infer<typeof S.PlausibilitySchema>;
export type Objective = z.infer<typeof S.ObjectiveSchema>;

// --- effects -------------------------------------------------------------
export type EffectOp = z.infer<typeof S.EffectOpSchema>;
export type Effect = z.infer<typeof S.EffectSchema>;
export type WorldEventType = z.infer<typeof S.WorldEventTypeSchema>;
export type WorldEvent = z.infer<typeof S.WorldEventSchema>;
export type ActorAction = z.infer<typeof S.ActorActionSchema>;
export type TemporaryEffect = z.infer<typeof S.TemporaryEffectSchema>;
export type Commitment = z.infer<typeof S.CommitmentSchema>;

// --- move ----------------------------------------------------------------
export type LeverId = z.infer<typeof S.LeverIdSchema>;
export type LeverParamValue = z.infer<typeof S.LeverParamValueSchema>;
export type LeverAction = z.infer<typeof S.LeverActionSchema>;
export type MoveSource = z.infer<typeof S.MoveSourceSchema>;
export type Move = z.infer<typeof S.MoveSchema>;

// --- conditions ----------------------------------------------------------
export type OpportunityTemplate = z.infer<typeof S.OpportunityTemplateSchema>;
export type TriggerRule = z.infer<typeof S.TriggerRuleSchema>;
export type ActorTrigger = z.infer<typeof S.ActorTriggerSchema>;

// --- world ---------------------------------------------------------------
export type Kpis = z.infer<typeof S.KpisSchema>;
export type KpiKey = z.infer<typeof S.KpiKeySchema>;
export type HomeKpis = z.infer<typeof S.HomeKpisSchema>;
export type CompanyOperating = z.infer<typeof S.CompanyOperatingSchema>;
export type FootprintEntry = z.infer<typeof S.FootprintEntrySchema>;
export type PipelineEntry = z.infer<typeof S.PipelineEntrySchema>;
export type CompanyStrategy = z.infer<typeof S.CompanyStrategySchema>;
export type CompanyState = z.infer<typeof S.CompanyStateSchema>;
export type MarketState = z.infer<typeof S.MarketStateSchema>;
export type ActorState = z.infer<typeof S.ActorStateSchema>;
export type EnvironmentState = z.infer<typeof S.EnvironmentStateSchema>;
export type Opportunity = z.infer<typeof S.OpportunitySchema>;
export type Tripwire = z.infer<typeof S.TripwireSchema>;
export type RoundDigest = z.infer<typeof S.RoundDigestSchema>;
export type CausalStep = z.infer<typeof S.CausalStepSchema>;
export type Mechanism = z.infer<typeof S.MechanismSchema>;
export type WorldMeta = z.infer<typeof S.WorldMetaSchema>;
export type WorldState = z.infer<typeof S.WorldStateSchema>;

// --- packs ---------------------------------------------------------------
export type NamedFact = z.infer<typeof S.NamedFactSchema>;
export type ActorDef = z.infer<typeof S.ActorDefSchema>;
export type CompetitorDef = z.infer<typeof S.CompetitorDefSchema>;
export type CustomerSegmentDef = z.infer<typeof S.CustomerSegmentDefSchema>;
export type PartnerDef = z.infer<typeof S.PartnerDefSchema>;
export type EffectTemplate = z.infer<typeof S.EffectTemplateSchema>;
export type ActionDef = z.infer<typeof S.ActionDefSchema>;
export type ClampRule = z.infer<typeof S.ClampRuleSchema>;
export type BaseRate = z.infer<typeof S.BaseRateSchema>;
export type SurpriseDef = z.infer<typeof S.SurpriseDefSchema>;
export type SeasonEntry = z.infer<typeof S.SeasonEntrySchema>;
export type EntryModeDef = z.infer<typeof S.EntryModeDefSchema>;
export type PositioningPreset = z.infer<typeof S.PositioningPresetSchema>;
export type RegulationItem = z.infer<typeof S.RegulationItemSchema>;
export type LeverParams = z.infer<typeof S.LeverParamsSchema>;
export type AwarenessParams = z.infer<typeof S.AwarenessParamsSchema>;
export type NpsParams = z.infer<typeof S.NpsParamsSchema>;
export type OnlineParams = z.infer<typeof S.OnlineParamsSchema>;
export type B2bParams = z.infer<typeof S.B2bParamsSchema>;
export type MarginParams = z.infer<typeof S.MarginParamsSchema>;
export type ModelParams = z.infer<typeof S.ModelParamsSchema>;
export type IndustryPack = z.infer<typeof S.IndustryPackSchema>;
export type CityDef = z.infer<typeof S.CityDefSchema>;
export type Analogy = z.infer<typeof S.AnalogySchema>;
export type CountryPack = z.infer<typeof S.CountryPackSchema>;
export type InternalPriority = z.infer<typeof S.InternalPrioritySchema>;
export type CompanyProfile = z.infer<typeof S.CompanyProfileSchema>;

// --- futures -------------------------------------------------------------
export type ReactionOption = z.infer<typeof S.ReactionOptionSchema>;
export type ActorReaction = z.infer<typeof S.ActorReactionSchema>;
export type ReactionTreeEntry = z.infer<typeof S.ReactionTreeEntrySchema>;
export type SurpriseCandidate = z.infer<typeof S.SurpriseCandidateSchema>;
export type ReactionTree = z.infer<typeof S.ReactionTreeSchema>;
export type Trajectory = z.infer<typeof S.TrajectorySchema>;
export type KpiBand = z.infer<typeof S.KpiBandSchema>;
export type KpiDistribution = z.infer<typeof S.KpiDistributionSchema>;
export type TrajectoryStats = z.infer<typeof S.TrajectoryStatsSchema>;
export type SelectionScores = z.infer<typeof S.SelectionScoresSchema>;
export type FutureWorld = z.infer<typeof S.FutureWorldSchema>;
/** PROMPT §4.4 Outcome, kept for compatibility (U4: = FutureWorld). */
export type Outcome = FutureWorld;
export type StateDiff = z.infer<typeof S.StateDiffSchema>;
export type TreeNode = z.infer<typeof S.TreeNodeSchema>;
export type GameTree = z.infer<typeof S.GameTreeSchema>;

// --- agents --------------------------------------------------------------
export type AgentTraceStep = z.infer<typeof S.AgentTraceStepSchema>;
export type DirectorActivation = z.infer<typeof S.DirectorActivationSchema>;
export type ActorAgentOutput = z.infer<typeof S.ActorAgentOutputSchema>;
export type AnalystOpportunity = z.infer<typeof S.AnalystOpportunitySchema>;
export type AnalystSuggest = z.infer<typeof S.AnalystSuggestSchema>;
export type AnalystParse = z.infer<typeof S.AnalystParseSchema>;
export type PatternDiscovery = z.infer<typeof S.PatternDiscoverySchema>;
export type ScenarioNarratives = z.infer<typeof S.ScenarioNarrativesSchema>;
export type RedTeam = z.infer<typeof S.RedTeamSchema>;
export type Scribe = z.infer<typeof S.ScribeSchema>;
export type Briefing = z.infer<typeof S.BriefingSchema>;
export type ResearchOutput = z.infer<typeof S.ResearchOutputSchema>;
export type EmergentSurprise = z.infer<typeof S.EmergentSurpriseSchema>;
export type EnvironmentOutput = z.infer<typeof S.EnvironmentOutputSchema>;

// --- api -----------------------------------------------------------------
export type GameContextRef = z.infer<typeof S.GameContextRefSchema>;
export type EntryDecision = z.infer<typeof S.EntryDecisionSchema>;
export type EntryOptions = z.infer<typeof S.EntryOptionsSchema>;
export type RoundResult = z.infer<typeof S.RoundResultSchema>;
export type Compare = z.infer<typeof S.CompareSchema>;
export type Memo = z.infer<typeof S.MemoSchema>;
export type Report = z.infer<typeof S.ReportSchema>;

// =========================================================================
// Non-data types
// =========================================================================

/** Interface contract: the resolved data a game runs on. */
export interface GameContext {
  company: CompanyProfile;
  country: CountryPack;
  industry: IndustryPack;
}

/** PROMPT §5.3 */
export interface CountryDataProvider {
  getCountry(cc: string): CountryPack;
  getIndustry(cc: string, industryId: string): IndustryPack;
  listIndustries(cc: string): string[];
  listCountries(): string[];
}

/** PROMPT §5.3 */
export interface CompanyDataProvider {
  getCompany(id: string): CompanyProfile;
  listCompanies(): string[];
}

/** PROMPT §5.3: mock now; Firecrawl later. */
export interface ResearchProvider {
  search(query: string): Promise<Evidence[]>;
}

/** A tagged slice of data handed to an agent by the Retriever. */
export interface DataSnippet {
  id: string;
  tags: string[];
  title: string;
  content: unknown;
  confidence?: Confidence;
  provenance?: Provenance;
  source?: string;
}

/** PROMPT §5.3: gives each agent only the relevant slices. */
export interface Retriever {
  forAgent(agentId: string, world: WorldState, k: number): DataSnippet[];
}

/** Injected clock; logic never reads the wall clock directly. */
export interface Clock {
  /** Milliseconds (epoch or relative). */
  now(): number;
  /** ISO timestamp for events. */
  iso(): string;
}

/** Raw environment variables (Cloudflare env, process.env, or {}). */
export type Env = Record<string, string | undefined>;

export type LlmMode = "mock" | "live";
export type ModelTier = "fast" | "smart";
