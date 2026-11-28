// Agent output schemas + agent trace (PROMPT §6, §7; U2 requiredAssumptions, U3, U4).
// Every agent returns structured JSON validated against one of these.
import { z } from "zod";
import { AgentGroupSchema, AssumptionSchema, EvidenceSchema, PhaseSchema } from "./common";
import { EffectSchema } from "./effects";
import { LeverIdSchema, MoveSchema } from "./move";
import { MechanismSchema, RoundDigestSchema, TripwireSchema } from "./world";
import { ReactionOptionSchema } from "./futures";

/** PROMPT §7: one step of the agent trace (UI animation + debugging). */
export const AgentTraceStepSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  role: z.string().optional(),
  group: z.union([AgentGroupSchema, z.literal("system")]).optional(),
  wave: z.number().int().min(0),
  phase: PhaseSchema,
  /** ms from an injected clock (deterministic in mock mode). */
  startedAt: z.number(),
  durationMs: z.number().min(0).optional(),
  summary: z.string(),
  effectsCount: z.number().int().min(0),
  mode: z.enum(["live", "mock", "fallback"]),
  /** Actors this step played or activated. */
  actorIds: z.array(z.string()).optional(),
  /** Actor ids / agent ids whose output this step reacted to (edges in the network view). */
  reactsTo: z.array(z.string()).optional(),
  warnings: z.array(z.string()).optional(),
});

/** Director: which actors to activate in a wave (≤ config.DEFAULTS.maxActorsPerWave). */
export const DirectorActivationSchema = z.object({
  wave: z.number().int().min(0),
  activations: z.array(
    z.object({
      actorId: z.string(),
      reason: z.string(),
      priority: z.literal([1, 2, 3]),
    }),
  ),
  /** True = no further waves needed (no material effects expected). */
  stop: z.boolean(),
  /** "Numbers win" / visibility checks: options rejected as inconsistent. */
  rejections: z.array(z.object({ actorId: z.string(), optionId: z.string(), reason: z.string() })),
  consistencyNotes: z.array(z.string()),
});

/** Competitor / customer / partner / regulator / internal agents: 2–3 options per actor played. */
export const ActorAgentOutputSchema = z.object({
  reactions: z
    .array(
      z.object({
        actorId: z.string(),
        /** What the actor observed (must be within its visibility). */
        observed: z.array(z.string()),
        options: z.array(ReactionOptionSchema).min(2).max(3),
        memoUpdate: z.string().optional(),
      }),
    )
    .min(1),
});

/** Analyst-generated opportunity/threat (PROMPT §8 mechanism 2). */
export const AnalystOpportunitySchema = z.object({
  kind: z.enum(["opportunity", "threat"]),
  title: z.string(),
  description: z.string(),
  suggestedLevers: z.array(LeverIdSchema),
  urgency: z.literal([1, 2, 3]),
  justification: z.string(),
  /** Event ids from the state diff that motivate it. */
  triggeredBy: z.array(z.string()),
});

/** Strategy Analyst: 3–5 moves across different postures + 0–3 opportunities. */
export const AnalystSuggestSchema = z.object({
  moves: z.array(MoveSchema).min(3).max(5),
  opportunities: z.array(AnalystOpportunitySchema).max(3),
  tradeoffs: z.string(),
});

/** Strategy Analyst: free text → Move (U2: list required assumptions, don't invent them). */
export const AnalystParseSchema = z.object({
  move: MoveSchema,
  /** "I understood this as: …" */
  interpretation: z.string(),
  warnings: z.array(z.string()),
  requiredAssumptions: z.array(AssumptionSchema),
  /** Parts of the text that could not be mapped onto a lever. */
  unmapped: z.array(z.string()),
});

/** Pattern discovery over all trajectories (U4 step 3, 1 LLM call). */
export const PatternDiscoverySchema = z.object({
  mechanisms: z.array(MechanismSchema),
  /** Factors that explain why trajectories diverge. */
  divergenceFactors: z.array(z.string()),
});

/** Scenario narratives for the selected worlds (U4 step 4, 1 LLM call). Numbers are not written here. */
export const ScenarioNarrativesSchema = z.object({
  worlds: z.array(
    z.object({
      worldId: z.string(),
      title: z.string(),
      narrative: z.string(),
      newOpportunityHints: z.array(z.string()),
    }),
  ),
});

/** Red Team: challenges the selection, builds/validates the Critical Risk world (pre-mortem). */
export const RedTeamSchema = z.object({
  critiques: z.array(z.object({ worldId: z.string(), issue: z.string(), severity: z.literal([1, 2, 3]) })),
  blindSpots: z.array(z.string()),
  /** Where the futures look overly optimistic. */
  optimismFlags: z.array(z.string()),
  criticalRisk: z.object({
    /** Existing candidate world to tag as Critical Risk, if one qualifies. */
    candidateWorldId: z.string().optional(),
    title: z.string(),
    narrative: z.string(),
    chain: z.array(z.string()),
    triggers: z.array(z.string()),
    kpisAtRisk: z.array(z.string()),
    preventiveActions: z.array(z.string()),
  }),
});

/** Scribe: memory compression, actor memos, tripwire maintenance. */
export const ScribeSchema = z.object({
  summary: z.string(),
  digest: RoundDigestSchema,
  /** actorId → new private memo. */
  actorMemos: z.record(z.string(), z.string()),
  tripwires: z.array(TripwireSchema),
});

/** Briefing agent: Phase 0 briefing narrative (mock: template). */
export const BriefingSchema = z.object({
  headline: z.string(),
  narrative: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      bullets: z.array(z.string()),
    }),
  ),
  keyUncertainties: z.array(z.string()),
  companyFit: z.object({
    strengths: z.array(z.string()),
    constraints: z.array(z.string()),
  }),
});

/** Research agent: new facts needed this round? (mock: from analogies). */
export const ResearchOutputSchema = z.object({
  needed: z.boolean(),
  queries: z.array(z.string()),
  findings: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      evidence: z.array(EvidenceSchema),
      assumptions: z.array(AssumptionSchema).optional(),
    }),
  ),
});

/** Environment agent: emergent surprise proposal (pack-list surprises are rolled by code). */
export const EmergentSurpriseSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  likelihood: z.number().min(0).max(1),
  effects: z.array(EffectSchema),
  rationale: z.string(),
  evidence: z.array(EvidenceSchema),
});

export const EnvironmentOutputSchema = z.object({
  macroDrift: z.array(EffectSchema),
  emergentSurprises: z.array(EmergentSurpriseSchema).max(3),
  notes: z.string().optional(),
});
