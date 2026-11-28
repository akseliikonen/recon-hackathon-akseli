// The world state ("notice board") and everything it contains.
// (PROMPT §4.1, §4.6; U1 meta, U3 actors, U4 Mechanism, U5 causal timeline/next actions, U7 commitments)
import { z } from "zod";
import {
  ActorPostureSchema,
  ActorTypeSchema,
  AgentGroupSchema,
  AssumptionSchema,
  ChannelIdSchema,
  EvidenceSchema,
  ObjectiveSchema,
  PhaseSchema,
  UnitSchema,
  VisibilityClassSchema,
} from "./common";
import { ConditionExprSchema } from "./conditions";
import {
  ActorActionSchema,
  CommitmentSchema,
  EffectSchema,
  TemporaryEffectSchema,
  WorldEventSchema,
} from "./effects";
import { LeverIdSchema, MoveSchema } from "./move";

/**
 * PROMPT §4.1 company KPIs (+ opexQ, b2bRevenueQ, capexThisQ, needed by §9).
 * Money is in the game currency (country pack `currency`), per quarter where suffixed Q.
 * Derived KPIs are recomputed by the state model; LLMs never write them directly.
 */
export const KpisSchema = z.object({
  storesOpen: z.number(),
  storesPipeline: z.number(),
  revenueQ: z.number(),
  onlineRevenueQ: z.number(),
  b2bRevenueQ: z.number(),
  grossMarginPct: z.number(),
  opexQ: z.number(),
  ebitQ: z.number(),
  cash: z.number(),
  capexThisQ: z.number(),
  capexCommitted: z.number(),
  marketSharePct: z.number(),
  /** 0..1 */
  awareness: z.number(),
  /** vs market leader = 1.0 */
  priceIndex: z.number(),
  staff: z.number(),
  /** -100..100 */
  nps: z.number(),
  /** 0..1.5; > 1 = the home market slips. */
  homeMarketStrain: z.number(),
});

export const KpiKeySchema = KpisSchema.keyof();

/** "Track company.homeKpis lightly" (PROMPT §9 homeMarketStrain penalties). */
export const HomeKpisSchema = z.object({
  revenueQ: z.number(),
  ebitQ: z.number(),
  /** 1 = home-market rollout on plan, < 1 = delayed. */
  rolloutPace: z.number(),
  /** Current revenue penalty applied to the home market from strain, in percent. */
  strainPenaltyPct: z.number(),
});

/**
 * Lever-controlled inputs and agent-adjustable modifiers the state model reads
 * (PROMPT §6 "demand / cost / operations / people modifiers", §9 formula inputs).
 * Neutral values: multipliers 1, percentages 0, one-off flows 0.
 */
export const CompanyOperatingSchema = z.object({
  /** Marketing spend per quarter (marketing lever). */
  marketingQ: z.number(),
  /** One-off financing inflow booked this quarter (finance lever). */
  financingQ: z.number(),
  /** One-off acquisition outflow this quarter (partnership/M&A lever). */
  acquisitionsQ: z.number(),
  /** Temporary extra costs per quarter (agents' cost effects, closures, penalties). */
  extraCostsQ: z.number(),
  /** Customer & Demand modifier on store/online revenue. */
  demandMult: z.number(),
  /** Partner/regulator modifier on opex (rents, terms, compliance). */
  costMult: z.number(),
  /**
   * People modifier on staff costs (wage changes, agreements), 1 = neutral.
   * Staff cost = kpis.staff × industry levers.staffCostPerHeadQ × wageMult.
   */
  wageMult: z.number(),
  /** Gross-margin points lost to supplier terms. */
  termsSqueezePct: z.number(),
  /** Gross-margin POINTS currently gained from private label / services (≤ industry margin.maxPrivateLabelPct). */
  privateLabelPct: z.number(),
  /** Operations service level, 1 = nominal. */
  serviceLevel: z.number(),
  /** Stores the logistics setup can serve (U7 capacity). */
  logisticsCapacityStores: z.number(),
  /** Management load of active moves, in company bandwidth units (§9 homeMarketStrain). */
  managementLoad: z.number(),
  /** Share of planned positions unfilled, 0..1 (People agent target). Omitted = 0. */
  staffingGapPct: UnitSchema.optional(),
});

export const FootprintEntrySchema = z.object({
  /** City id from the country pack. */
  city: z.string(),
  stores: z.number().int(),
  openedRound: z.number().int(),
});

/** Stores decided but not yet open (U7 lead times). */
export const PipelineEntrySchema = z.object({
  id: z.string(),
  city: z.string(),
  stores: z.number().int(),
  decidedRound: z.number().int(),
  opensRound: z.number().int(),
  capexPerStore: z.number(),
  sourceMoveId: z.string().optional(),
  /** Taken over from an acquired chain: opens already ramped up (no ramp curve). */
  acquired: z.boolean().optional(),
  /** Earliest round it may open (decision + pack/entry-mode/deal lead time, U7); accelerate can't go below it. */
  earliestOpensRound: z.number().int().optional(),
});

export const CompanyStrategySchema = z.object({
  /** Entry mode id from the industry pack `entryModes`. */
  entryMode: z.string(),
  /** Positioning id from the industry pack `positioningPresets` (or custom text). */
  positioning: z.string(),
  channels: z.array(ChannelIdSchema),
  activeMoves: z.array(MoveSchema),
});

export const CompanyStateSchema = z.object({
  kpis: KpisSchema,
  homeKpis: HomeKpisSchema,
  operating: CompanyOperatingSchema,
  footprint: z.array(FootprintEntrySchema),
  pipeline: z.array(PipelineEntrySchema),
  strategy: CompanyStrategySchema,
  /** U7: contractual commitments and decisions that stay in force. */
  commitments: z.array(CommitmentSchema),
  /** Editable defaults + agent-made assumptions. */
  assumptions: z.array(AssumptionSchema),
  /** Finance / stage-gate flags, e.g. "capex_frozen", "stage_gate_pending" (CFO agent target). Omitted = []. */
  flags: z.array(z.string()).optional(),
});

export const MarketStateSchema = z.object({
  sizeQ: z.number(),
  growthPctYoY: z.number(),
  priceLevelIndex: z.number(),
  seasonFactor: z.number(),
  /** Percent by actorId, incl. the company id and "others"; sums to 100. */
  shares: z.record(z.string(), z.number()),
});

/** PROMPT §4.1 ActorState (+ U3 group/visibility/incentives, U5 relationship). */
export const ActorStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: ActorTypeSchema,
  /** Concrete kind from data, e.g. "landlord", "union", "discount_retailer". */
  kind: z.string().optional(),
  group: AgentGroupSchema,
  visibility: VisibilityClassSchema,
  posture: ActorPostureSchema,
  resources: z.record(z.string(), z.number()),
  /** Actor KPIs, e.g. { stores, priceIndex, revenueQ, aggressiveness, overlap }. */
  kpis: z.record(z.string(), z.number()),
  /** Actor's private memory (Scribe). */
  memo: z.string(),
  lastActions: z.array(ActorActionSchema),
  /** Relationship with the company, -1 (hostile) .. 1 (close partner). */
  relationship: z.number().min(-1).max(1).optional(),
  /** U5: current incentives (may shift as the world changes). */
  incentives: z.array(ObjectiveSchema).optional(),
});

export const EnvironmentStateSchema = z.object({
  macro: z.object({
    consumerConfidence: z.number(),
    interestRatePct: z.number(),
    inflationPct: z.number(),
    /** Target-market currency vs the company's home currency (1 = same currency). */
    fxVsHome: z.number(),
  }),
  regulatory: z.object({ flags: z.array(z.string()) }),
  /** Generic season id from the industry pack `seasonCalendar`. */
  season: z.string(),
  media: z.object({
    /** -1..1 */
    sentiment: z.number(),
    topStories: z.array(z.string()),
  }),
});

/** PROMPT §4.6. */
export const OpportunitySchema = z.object({
  id: z.string(),
  kind: z.enum(["opportunity", "threat"]),
  title: z.string(),
  description: z.string(),
  /** Event ids that triggered it. */
  triggeredBy: z.array(z.string()),
  suggestedLevers: z.array(LeverIdSchema),
  expiresRound: z.number().int().optional(),
  urgency: z.literal([1, 2, 3]),
  createdRound: z.number().int(),
  source: z.enum(["rule", "analyst"]),
  ruleId: z.string().optional(),
  /** Analyst-generated: why. */
  justification: z.string().optional(),
  forcesDecision: z.boolean().optional(),
  /** Prefilled move when the player selects the opportunity. */
  prefillMove: MoveSchema.optional(),
});

/** PROMPT §4.6 Tripwire (U5 `signals` = tripwires; one list). */
export const TripwireSchema = z.object({
  id: z.string(),
  signal: z.string(),
  /** Real-world source to monitor, e.g. a statistics office or a competitor's reports. */
  source: z.string(),
  /** Human-readable threshold, e.g. "competitor price index < 0.92". */
  threshold: z.string(),
  frequency: z.string(),
  revisitDecision: z.string(),
  status: z.enum(["ok", "warning", "tripped"]),
  /** Optional machine check for status updates. */
  condition: ConditionExprSchema.optional(),
});

/** Scribe's per-round digest (PROMPT §4.1 memory.lastRounds). */
export const RoundDigestSchema = z.object({
  round: z.number().int(),
  quarterLabel: z.string(),
  moveTitle: z.string(),
  worldTitle: z.string(),
  summary: z.string(),
  keyEvents: z.array(z.string()),
  kpis: KpisSchema.partial(),
});

/** U5: one step of "why the simulation got there". */
export const CausalStepSchema = z.object({
  id: z.string(),
  order: z.number().int().min(0),
  round: z.number().int().min(0),
  wave: z.number().int().min(0).optional(),
  /** actorId | agentId | "player" | "surprise" | "model". */
  actorId: z.string(),
  action: z.string(),
  why: z.string(),
  /** Human-readable changes, e.g. "price index -8%". */
  changed: z.array(z.string()),
  effects: z.array(EffectSchema).optional(),
  eventIds: z.array(z.string()),
  evidence: z.array(EvidenceSchema),
});

/** U4: a recurring causal chain found across sampled trajectories. */
export const MechanismSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** e.g. ["single distributor", "weak bargaining power", "price concessions", "falling margin"]. */
  chain: z.array(z.string()).min(2),
  /** Share of sampled trajectories exhibiting it, 0..1. */
  frequency: UnitSchema,
  /** KPI keys or world-state paths. */
  affectedKpis: z.array(z.string()),
  thresholds: z
    .array(
      z.object({
        metric: z.string(),
        value: z.number(),
        direction: z.enum(["above", "below"]),
        description: z.string(),
      }),
    )
    .optional(),
  evidence: z.array(EvidenceSchema),
  kind: z.enum(["risk", "opportunity", "dependency", "tipping_point", "interaction"]).optional(),
  description: z.string().optional(),
  trajectoryIds: z.array(z.string()).optional(),
});

export const WorldMetaSchema = z.object({
  gameId: z.string(),
  round: z.number().int().min(0),
  /** e.g. "Q1 2027". */
  quarterLabel: z.string(),
  phase: PhaseSchema,
  seed: z.union([z.number(), z.string()]),
  /** U1 primary strategic question; every agent prompt receives it. */
  strategicQuestion: z.string(),
  companyId: z.string(),
  countryCode: z.string(),
  industryId: z.string(),
  /** Calendar anchor for round 0 (quarter labels and seasons derive from it). */
  startYear: z.number().int(),
  startQuarter: z.literal([1, 2, 3, 4]),
  /** U5: simulated time horizon of the trajectory that produced this state, in rounds. */
  horizonRounds: z.number().int().min(0).optional(),
  /** U5: id of the decision (move) that started the trajectory leading here. */
  originMoveId: z.string().optional(),
});

/** PROMPT §4.1 WorldState + U5/U7 additions (see the interface contract). */
export const WorldStateSchema = z.object({
  meta: WorldMetaSchema,
  company: CompanyStateSchema,
  market: MarketStateSchema,
  actors: z.record(z.string(), ActorStateSchema),
  environment: EnvironmentStateSchema,
  opportunities: z.array(OpportunitySchema),
  /** = U5 `signals`. */
  tripwires: z.array(TripwireSchema),
  eventLog: z.array(WorldEventSchema),
  memory: z.object({
    summary: z.string(),
    lastRounds: z.array(RoundDigestSchema),
  }),
  causalTimeline: z.array(CausalStepSchema),
  mechanisms: z.array(MechanismSchema),
  nextActions: z.array(MoveSchema),
  temporaryEffects: z.array(TemporaryEffectSchema),
});
