// Reaction options → trajectories → future worlds → tree. (U4, U5, U6; PROMPT §4.4, §4.5 as overridden)
import { z } from "zod";
import {
  AgentGroupSchema,
  AssumptionSchema,
  ConfidenceSchema,
  EvidenceSchema,
  PlausibilitySchema,
  UnitSchema,
} from "./common";
import { EffectSchema } from "./effects";
import { MoveSchema } from "./move";
import { KpiKeySchema, KpisSchema, MechanismSchema, CausalStepSchema, WorldStateSchema } from "./world";

/**
 * U4 step 1: one alternative reaction of an actor (2–3 per activated actor).
 * `likelihood` is the agent's rough estimate; the sampler normalises per actor.
 */
export const ReactionOptionSchema = z.object({
  id: z.string(),
  actorId: z.string(),
  title: z.string(),
  description: z.string(),
  /** Action-menu id or "custom". */
  action: z.string(),
  /** Links to base rates (calibrator). */
  reactionType: z.string(),
  likelihood: UnitSchema,
  effects: z.array(EffectSchema),
  rationale: z.string(),
  evidence: z.array(EvidenceSchema),
  assumptions: z.array(AssumptionSchema).optional(),
  confidence: ConfidenceSchema,
  visibility: z.enum(["public", "private"]),
  intensity: z.enum(["low", "medium", "high"]).optional(),
  /** Only available if at least one of these upstream option ids was taken (chain reactions). */
  requires: z.array(z.string()).optional(),
  /** Event / option ids this reacts to. */
  reactsTo: z.array(z.string()).optional(),
});

/** A realised reaction inside a trajectory / future world ("which actor did what"). */
export const ActorReactionSchema = z.object({
  actorId: z.string(),
  actorName: z.string(),
  wave: z.number().int().min(0),
  optionId: z.string(),
  action: z.string(),
  reactionType: z.string(),
  title: z.string(),
  description: z.string(),
  effects: z.array(EffectSchema),
  rationale: z.string(),
  evidence: z.array(EvidenceSchema),
  visibility: z.enum(["public", "private"]),
});

export const ReactionTreeEntrySchema = z.object({
  actorId: z.string(),
  agentId: z.string(),
  group: AgentGroupSchema,
  wave: z.number().int().min(0),
  options: z.array(ReactionOptionSchema).min(1),
  /** What the actor could observe (U3), summarised. */
  observed: z.array(z.string()).optional(),
  source: z.enum(["llm", "mock", "fallback"]),
});

/** A surprise that may enter trajectories: from the pack list or proposed by the Environment agent. */
export const SurpriseCandidateSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  /** Chance per round used by the sampler. */
  likelihood: UnitSchema,
  effects: z.array(EffectSchema),
  source: z.enum(["list", "emergent"]),
  /** Pack SurpriseDef id when source = "list". */
  surpriseId: z.string().optional(),
  rationale: z.string().optional(),
  evidence: z.array(EvidenceSchema).optional(),
});

/** U4: all reaction options generated for one decision (reused by "Generate more futures"). */
export const ReactionTreeSchema = z.object({
  id: z.string(),
  /** Decision point (node) the tree belongs to; keys the common random numbers (U6). */
  nodeId: z.string(),
  moveId: z.string(),
  seed: z.union([z.number(), z.string()]),
  waves: z.array(
    z.object({
      wave: z.number().int().min(0),
      entries: z.array(ReactionTreeEntrySchema),
    }),
  ),
  surprises: z.array(SurpriseCandidateSchema),
  macroDrift: z.array(EffectSchema),
  createdAt: z.string(),
});

/** U4 step 2: one sampled trajectory, applied with the deterministic state model. */
export const TrajectorySchema = z.object({
  id: z.string(),
  index: z.number().int().min(0),
  choices: z.array(z.object({ actorId: z.string(), wave: z.number().int().min(0), optionId: z.string() })),
  surpriseIds: z.array(z.string()),
  /** Product of the option likelihoods (sampling weight). */
  weight: z.number().min(0),
  /** Magnitude of KPI change (used by beam search and selection). */
  impact: z.number(),
  /** Beam score = weight × impact (or as documented by the sampler). */
  score: z.number(),
  finalKpis: KpisSchema,
  kpiDelta: KpisSchema.partial(),
  /** Feature vector for clustering, e.g. { priceWar: true, cashNegative: false }. */
  features: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  tags: z.array(z.string()),
  mechanismIds: z.array(z.string()),
  clusterId: z.string().optional(),
});

export const KpiBandSchema = z.object({
  label: z.string(),
  share: UnitSchema,
  min: z.number().optional(),
  max: z.number().optional(),
});

/** U4: distribution of a KPI across trajectories, e.g. "38% of trajectories: revenue below X". */
export const KpiDistributionSchema = z.object({
  kpi: KpiKeySchema,
  bands: z.array(KpiBandSchema),
});

export const TrajectoryStatsSchema = z.object({
  /** Trajectories sampled. */
  n: z.number().int().min(0),
  /** Kept after beam pruning. */
  kept: z.number().int().min(0),
  beamWidth: z.number().int().min(1),
  depth: z.number().int().min(1),
  seed: z.union([z.number(), z.string()]),
  clusters: z.number().int().min(0),
  kpis: z.array(
    z.object({
      kpi: KpiKeySchema,
      mean: z.number(),
      p5: z.number(),
      p50: z.number(),
      p95: z.number(),
      min: z.number(),
      max: z.number(),
    }),
  ),
  distribution: z.array(KpiDistributionSchema),
  optionFrequencies: z.array(z.object({ actorId: z.string(), optionId: z.string(), share: UnitSchema })),
  surpriseFrequencies: z.array(z.object({ surpriseId: z.string(), share: UnitSchema })),
});

/** U4 scenario-selection scores (0..1 each; weights in config.DEFAULTS.selectionWeights). */
export const SelectionScoresSchema = z.object({
  plausibility: UnitSchema,
  impact: UnitSchema,
  novelty: UnitSchema,
  diversity: UnitSchema,
  actionability: UnitSchema,
  total: z.number(),
});

/** U4/U5: a selected future world (interface contract). Honesty rule: no "probability" fields. */
export const FutureWorldSchema = z.object({
  id: z.string(),
  kind: z.enum(["baseline", "critical_risk", "discovery", "other"]),
  title: z.string(),
  narrative: z.string(),
  /** Share of simulated trajectories in this world's cluster, 0..1 (uncalibrated). */
  simShare: UnitSchema,
  plausibility: PlausibilitySchema,
  /** Calibrator output (base-rate blend), "estimated likelihood (uncalibrated)", 0..1. */
  estimatedLikelihood: UnitSchema,
  trajectoryIds: z.array(z.string()),
  effects: z.array(EffectSchema),
  reactions: z.array(ActorReactionSchema),
  causalTimeline: z.array(CausalStepSchema),
  mechanismIds: z.array(z.string()),
  /** Computed by the state model, never by the LLM. */
  kpiPreview: KpisSchema.partial(),
  distribution: z.array(KpiDistributionSchema).optional(),
  rationale: z.array(EvidenceSchema),
  newOpportunityHints: z.array(z.string()),
  isCriticalRisk: z.boolean(),
  scores: SelectionScoresSchema.optional(),
  surpriseIds: z.array(z.string()).optional(),
  representativeTrajectoryId: z.string().optional(),
  /** Critical assumptions/uncertainties behind this world (U5). */
  assumptions: z.array(AssumptionSchema).optional(),
});

/** PROMPT §4.4 Outcome, kept for compatibility: an alias of FutureWorld. */
export const OutcomeSchema = FutureWorldSchema;

const DiffValueSchema = z.union([z.number(), z.string(), z.boolean(), z.null(), z.array(z.string())]);

/** U5 diffFromParent: computed, not written by the LLM. */
export const StateDiffSchema = z.object({
  kpis: z.array(
    z.object({
      key: KpiKeySchema,
      from: z.number(),
      to: z.number(),
      delta: z.number(),
      deltaPct: z.number().optional(),
    }),
  ),
  changes: z.array(z.object({ path: z.string(), from: DiffValueSchema, to: DiffValueSchema })),
  summary: z.array(z.string()),
});

/** Interface contract TreeNode (U6). Immutable after creation except `childIds`. */
export const TreeNodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  round: z.number().int().min(0),
  kind: z.enum(["root", "decision", "outcome"]),
  state: WorldStateSchema,
  /** The decision branch that led here. */
  moveTaken: MoveSchema.optional(),
  /** All worlds generated for moveTaken (chosen + unchosen alternatives). */
  worlds: z.array(FutureWorldSchema).optional(),
  mechanisms: z.array(MechanismSchema).optional(),
  /** The outcome branch that led here. */
  chosenWorldId: z.string().optional(),
  /** Product of sim shares along the path (uncalibrated), 0..1. */
  pathPlausibility: UnitSchema,
  /** Product of estimated likelihoods along the path (uncalibrated), 0..1. */
  pathEstimatedLikelihood: UnitSchema.optional(),
  diffFromParent: StateDiffSchema.optional(),
  createdAt: z.string(),
  childIds: z.array(z.string()),
  /** Kept so "Generate more futures" and counterfactuals can reuse it. */
  reactionTree: ReactionTreeSchema.optional(),
  trajectoryStats: TrajectoryStatsSchema.optional(),
  label: z.string().optional(),
});

/** PROMPT §4.5 GameTree. */
export const GameTreeSchema = z.object({
  gameId: z.string(),
  nodes: z.record(z.string(), TreeNodeSchema),
  rootId: z.string(),
  currentId: z.string(),
});
