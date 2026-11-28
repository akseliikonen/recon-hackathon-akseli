// Strategic Learning layer schemas (PROMPT_UPDATE_2 §7–§16, §20–§21). Generic: no company names.
import { z } from "zod";

/** Generic strategic themes that both candidate futures and leadership records are tagged with. */
export const ThemeSchema = z.enum([
  "competitive_price",
  "competitive_escalation",
  "customer_response",
  "resource_strain",
  "capital",
  "supplier_dependency",
  "regulatory",
  "demand_upside",
]);
export type Theme = z.infer<typeof ThemeSchema>;

/** §7 provenance of organisational knowledge. */
export const OrgProvenanceSchema = z.enum(["public_fact", "user_provided", "synthetic", "inferred", "assumption"]);

export const OrgSourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.string(),
  provenance: OrgProvenanceSchema,
  date: z.string().optional(),
  excerpt: z.string().optional(),
});
export type OrgSource = z.infer<typeof OrgSourceSchema>;

const Themed = { themes: z.array(ThemeSchema), sourceIds: z.array(z.string()) };

export const LeadershipAssumptionSchema = z.object({
  id: z.string(),
  statement: z.string(),
  ...Themed,
  status: z.enum(["explicit", "inferred", "unknown"]),
  confidence: z.enum(["high", "medium", "low", "unknown"]),
  strategicRelevance: z.string(),
  owner: z.string().optional(),
  /** "benign" = leadership assumes this theme will not hurt (challengeable); "expected" = leadership anticipates it. */
  stance: z.enum(["benign", "expected"]).default("benign"),
});
export type LeadershipAssumption = z.infer<typeof LeadershipAssumptionSchema>;

export const ThemedItemSchema = z.object({ text: z.string(), ...Themed });
export type ThemedItem = z.infer<typeof ThemedItemSchema>;

export const FeedbackKindSchema = z.enum(["already_considered", "new_insight", "challenges_assumption", "needs_investigation"]);
export type FeedbackKind = z.infer<typeof FeedbackKindSchema>;

export const ExploredInsightSchema = z.object({
  insightId: z.string(),
  themes: z.array(ThemeSchema),
  title: z.string(),
  feedback: FeedbackKindSchema.optional(),
  /** Hypothetical circumstances (branch node) under which it was discovered (§15). */
  discoveredAtNodeId: z.string().optional(),
  /** How many times it has been shown. */
  timesShown: z.number().int().min(0),
});
export type ExploredInsight = z.infer<typeof ExploredInsightSchema>;

/** §8 Leadership Belief State — leadership's documented understanding, not objective reality. */
export const LeadershipBeliefStateSchema = z.object({
  profileId: z.string(),
  strategicObjectives: z.array(z.string()),
  assumptions: z.array(LeadershipAssumptionSchema),
  expectedReactions: z.array(z.object({ actorRef: z.string(), expectation: z.string(), ...Themed })),
  knownRisks: z.array(ThemedItemSchema),
  knownOpportunities: z.array(ThemedItemSchema),
  openQuestions: z.array(ThemedItemSchema),
  priorDecisions: z.array(z.object({ id: z.string(), title: z.string(), date: z.string().optional(), sourceIds: z.array(z.string()) })),
  disagreements: z.array(ThemedItemSchema),
  exploredInsights: z.array(ExploredInsightSchema),
});
export type LeadershipBeliefState = z.infer<typeof LeadershipBeliefStateSchema>;

export const LeadershipProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  belief: LeadershipBeliefStateSchema,
});
export type LeadershipProfile = z.infer<typeof LeadershipProfileSchema>;

export const OrgKnowledgeSchema = z.object({
  meta: z.object({ id: z.string(), companyId: z.string(), version: z.string(), label: z.string(), updatedAt: z.string(), notice: z.string() }),
  sources: z.array(OrgSourceSchema),
  profiles: z.array(LeadershipProfileSchema).min(1),
  /** PROMPT_UPDATE_3 §8: prepared strategic plans from the organisation's own records (entry option ids per decision). */
  preparedPlans: z
    .array(z.object({ id: z.string(), title: z.string(), summary: z.string(), sourceIds: z.array(z.string()), selections: z.record(z.string(), z.string()) }))
    .optional(),
});
export type OrgKnowledge = z.infer<typeof OrgKnowledgeSchema>;

/** §8 epistemic rule: absence of a record is not proof of ignorance. */
export const CoverageSchema = z.enum(["explicit", "discussed_unresolved", "assumed_fine", "inferred", "not_addressed"]);
export type Coverage = z.infer<typeof CoverageSchema>;

export const OrdinalSchema = z.enum(["high", "medium", "low"]);
export type Ordinal = z.infer<typeof OrdinalSchema>;

/** §10 exploration brief (guidance for the Director, never predetermined outcomes). */
export const ExplorationBriefSchema = z.object({
  priorityQuestions: z.array(z.string()),
  assumptionsToStressTest: z.array(z.object({ assumptionId: z.string(), statement: z.string() })),
  potentialBlindSpots: z.array(z.string()),
  evidenceRefs: z.array(z.string()),
  suggestedActors: z.array(z.string()),
  /** Always true: at least one candidate is generated without the brief's hypotheses (§10). */
  openExplorationRequired: z.boolean(),
  focusThemes: z.array(ThemeSchema),
});
export type ExplorationBrief = z.infer<typeof ExplorationBriefSchema>;

/** §11 classes. */
export const InsightClassSchema = z.enum(["already_understood", "underexplored", "potential_blind_spot", "assumption_challenge", "new_opportunity", "uncertain"]);
export type InsightClass = z.infer<typeof InsightClassSchema>;

/** §13 Strategic Insight. */
export const StrategicInsightSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  classification: InsightClassSchema,
  themes: z.array(ThemeSchema),
  causalChain: z.array(z.string()),
  relatedWorldIds: z.array(z.string()),
  challengedAssumptionIds: z.array(z.string()),
  leadershipEvidenceRefs: z.array(z.string()),
  simulationEvidenceRefs: z.array(z.string()),
  strategicImpact: OrdinalSchema,
  plausibility: OrdinalSchema,
  decisionRelevance: z.string(),
  uncertainty: z.string(),
  suggestedResearchQuestion: z.string(),
  potentialResponses: z.array(z.string()),
  signalsToWatch: z.array(z.string()),
  /** "This dependency does not appear to have been addressed in the available leadership records." */
  leadershipContext: z.string(),
  /** PROMPT_UPDATE_3 §12: one short, plain-language headline for the primary insight. */
  headline: z.string().optional(),
});
export type StrategicInsight = z.infer<typeof StrategicInsightSchema>;

/** §12 ordinal information-value assessment of one candidate future (internal scores are not shown as measures). */
export const InformationValueSchema = z.object({
  plausibility: OrdinalSchema,
  strategicImpact: OrdinalSchema,
  knowledgeGap: OrdinalSchema,
  decisionRelevance: OrdinalSchema,
  actionability: OrdinalSchema,
  marginalDiversity: OrdinalSchema,
  evidenceQuality: OrdinalSchema,
});
export type InformationValue = z.infer<typeof InformationValueSchema>;

export const SelectedWorldSchema = z.object({
  worldId: z.string(),
  role: z.enum(["reference", "risk_or_challenge", "discovery", "other"]),
  value: InformationValueSchema,
  themes: z.array(ThemeSchema),
  /** §19.3 "Why this matters to your leadership team". */
  whyThisMatters: z.string(),
  insightIds: z.array(z.string()),
});
export type SelectedWorld = z.infer<typeof SelectedWorldSchema>;

export const ExperimentSchema = z.object({ title: z.string(), why: z.string(), moveText: z.string() });

export const NextQuestionSchema = z.object({
  question: z.string(),
  why: z.string(),
  experiments: z.array(ExperimentSchema),
});
export type NextQuestion = z.infer<typeof NextQuestionSchema>;

/** Output of the Strategic Learning layer for one decision. */
export const LearningResultSchema = z.object({
  profileId: z.string(),
  brief: ExplorationBriefSchema,
  candidates: z.array(z.object({ worldId: z.string(), title: z.string(), themes: z.array(ThemeSchema), plausibility: OrdinalSchema, impact: OrdinalSchema, strategicTitle: z.string().optional(), summary: z.string().optional(), consequence: z.string().optional() })),
  insights: z.array(StrategicInsightSchema),
  selection: z.array(SelectedWorldSchema),
  /** §21 generic baseline (plausibility + impact + diversity only), for comparison. */
  baseline: z.array(z.object({ worldId: z.string(), reason: z.string() })),
  /** How the adaptive selection differs from the baseline, in words. */
  comparison: z.string(),
  nextQuestion: NextQuestionSchema,
  notes: z.array(z.string()),
});
export type LearningResult = z.infer<typeof LearningResultSchema>;
