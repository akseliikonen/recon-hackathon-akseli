// Effects, events, actor actions, temporary effects, commitments. (PROMPT §4.2; U7)
import { z } from "zod";
import { ConfidenceSchema, EvidenceSchema } from "./common";

/**
 * PROMPT §4.2. LLMs never edit numbers directly; they return Effects that are
 * whitelisted (world/paths.ts), clamped (industry pack `clamps`) and applied
 * deterministically. `push`/`remove` operate on string lists (e.g. regulatory flags).
 */
export const EffectOpSchema = z.enum(["add", "mul", "set", "push", "remove"]);

export const EffectSchema = z.object({
  /** Whitelisted dotted path, e.g. "company.kpis.priceIndex", "actors.<id>.posture". */
  path: z.string(),
  op: EffectOpSchema,
  value: z.union([z.number(), z.string()]),
  /** Temporary effect: reverted after this many rounds. Omitted = permanent. */
  durationRounds: z.number().int().min(1).optional(),
  reason: z.string(),
  /** agentId | "player" | "surprise" | "model" that proposed it. */
  source: z.string().optional(),
  evidence: z.array(EvidenceSchema).optional(),
});

/** PROMPT §4.2 WorldEvent.type (+ "consistency" for U7 rejections/adjustments). */
export const WorldEventTypeSchema = z.enum([
  "move",
  "reaction",
  "surprise",
  "derived",
  "opportunity",
  "research",
  "consistency",
]);

/** PROMPT §4.2. The eventLog is append-only; every change is an event. */
export const WorldEventSchema = z.object({
  id: z.string(),
  round: z.number().int().min(0),
  wave: z.number().int().min(0),
  /** agentId | "player" | "surprise" | "model". */
  source: z.string(),
  type: WorldEventTypeSchema,
  title: z.string(),
  description: z.string(),
  effects: z.array(EffectSchema),
  evidence: z.array(EvidenceSchema),
  /** Deterministic: from an injected clock or derived from the round (never the wall clock in logic). */
  timestamp: z.string(),
  actorId: z.string().optional(),
  /** Move id when the event records the player's move (state model applyMove). */
  moveId: z.string().optional(),
  /** Whether outside actors can observe this event (U3). Default: public. */
  visibility: z.enum(["public", "private"]).optional(),
});

/** What an actor did in a round (PROMPT §4.1 ActorState.lastActions). */
export const ActorActionSchema = z.object({
  id: z.string(),
  actorId: z.string(),
  round: z.number().int().min(0),
  wave: z.number().int().min(0),
  /** Action-menu id (industry pack `actionMenu`) or "custom". */
  action: z.string(),
  title: z.string(),
  description: z.string(),
  effects: z.array(EffectSchema),
  rationale: z.string(),
  evidence: z.array(EvidenceSchema),
  confidence: ConfidenceSchema,
  visibility: z.enum(["public", "private"]),
  /** Event / action / option ids this reacts to (chain reactions, U3). */
  reactsTo: z.array(z.string()).optional(),
});

/**
 * An active temporary effect (PROMPT §4.2 durationRounds). The world layer stores
 * what it needs to revert it: either an explicit inverse effect or the previous value.
 */
export const TemporaryEffectSchema = z.object({
  id: z.string(),
  effect: EffectSchema,
  appliedRound: z.number().int().min(0),
  /** First round in which the effect is no longer active. */
  expiresRound: z.number().int().min(0),
  sourceEventId: z.string().optional(),
  inverse: EffectSchema.optional(),
  previousValue: z.union([z.number(), z.string(), z.array(z.string()), z.null()]).optional(),
});

/** U7: earlier contractual commitments and decisions stay in force in later rounds. */
export const CommitmentSchema = z.object({
  id: z.string(),
  kind: z.enum(["capex", "lease", "contract", "financing", "partnership", "hiring", "pricing", "supply", "other"]),
  description: z.string(),
  madeRound: z.number().int().min(0),
  /** Last round the commitment binds (omitted = open-ended). */
  untilRound: z.number().int().min(0).optional(),
  /** One-off amount (currency of the game), e.g. committed capex. */
  amount: z.number().optional(),
  /** Recurring amount per quarter, e.g. a lease. */
  amountPerQ: z.number().optional(),
  counterpartyId: z.string().optional(),
  sourceMoveId: z.string().optional(),
  terms: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
  status: z.enum(["active", "fulfilled", "cancelled", "breached"]),
});
