// Shared primitives: confidence/provenance, Fact<T>, evidence, assumptions,
// pack metadata, postures, actor categories, phases. (PROMPT §2, §4.1, §4.6, §5; U1, U3)
import { z } from "zod";

/** PROMPT §2 Phase 0: data confidence of a fact. */
export const ConfidenceSchema = z.enum(["verified", "estimate", "assumption", "placeholder"]);

/** U1: where a fact comes from. UI tags: FACT, USER, INFERRED, ASSUMED. */
export const ProvenanceSchema = z.enum(["fact", "user_provided", "inferred", "assumption"]);

/**
 * Wraps a value schema into a Fact: every leaf fact that comes from research or the
 * user carries confidence + provenance (+ optional source, as-of date and notes).
 */
export function factOf<T extends z.ZodType>(value: T) {
  return z.object({
    value,
    confidence: ConfidenceSchema,
    provenance: ProvenanceSchema,
    /** Data id, publication name or URL. */
    source: z.string().optional(),
    /** ISO date or period label the value refers to, e.g. "2025" or "2026-03-01". */
    asOf: z.string().optional(),
    notes: z.string().optional(),
  });
}

export const FactNumberSchema = factOf(z.number());
export const FactStringSchema = factOf(z.string());
export const FactStringListSchema = factOf(z.array(z.string()));

/** A fraction in [0, 1]. */
export const UnitSchema = z.number().min(0).max(1);

/** PROMPT §4.2 (+ "research", U1). `ref` is a data id, analogy id or URL. */
export const EvidenceSchema = z.object({
  kind: z.enum(["data", "analogy", "assumption", "research"]),
  ref: z.string(),
  confidence: ConfidenceSchema,
  note: z.string().optional(),
});

/** Scalar used by assumptions and lever params. */
export const ScalarSchema = z.union([z.number(), z.string(), z.boolean()]);

/**
 * PROMPT §4.6 + U1 provenance + U8 assumption register.
 * `owner` is an agentId or "player".
 */
export const AssumptionSchema = z.object({
  id: z.string(),
  text: z.string(),
  value: ScalarSchema.optional(),
  confidence: ConfidenceSchema,
  provenance: ProvenanceSchema,
  owner: z.string(),
  /** Whether the player may edit it in the UI (entry defaults, required assumptions). */
  editable: z.boolean().optional(),
  /** Free category, e.g. "financing", "supply_chain", "staffing". */
  category: z.string().optional(),
  /** World-state paths this assumption feeds, e.g. "company.operating.marketingQ". */
  affects: z.array(z.string()).optional(),
  /** Round in which it was made. */
  createdRound: z.number().int().optional(),
  /** U8: ids of trajectories / worlds / nodes in which this assumption broke. */
  brokenIn: z.array(z.string()).optional(),
});

/** PROMPT §5.1: packs are versioned and labelled. */
export const PackMetaSchema = z.object({
  id: z.string(),
  version: z.string(),
  label: z.enum(["curated", "ai_generated_draft"]),
  /** ISO date. */
  updatedAt: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
});

/** A source an agent or the briefing can cite. */
export const SourceRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string().optional(),
  kind: z.enum(["statistics", "registry", "media", "company", "regulator", "industry", "research", "other"]).optional(),
  notes: z.string().optional(),
});

/** PROMPT §4.1 ActorState.posture. */
export const ActorPostureSchema = z.enum(["passive", "watchful", "defensive", "aggressive", "cooperative"]);

/** PROMPT §4.3 Move.posture. */
export const MovePostureSchema = z.enum(["attack", "defend", "adapt", "wait", "retreat"]);

/**
 * Broad actor categories the engine reasons over. Concrete actor kinds
 * (landlord, union, supplier, ...) are data (`ActorDef.kind`), not code (U3).
 */
export const ActorTypeSchema = z.enum([
  "competitor",
  "customer",
  "partner",
  "regulator",
  "public",
  "internal",
  "environment",
]);

/** U3 cells: red = competitors, green = customers/partners/regulators, blue_internal = own departments, white = adjudicator. */
export const AgentGroupSchema = z.enum(["red", "green", "blue_internal", "white"]);

/**
 * U3 information asymmetry: what an actor may observe.
 * - public: public market info + public moves
 * - counterparty: public + its own relationship/terms with the company
 * - regulator: public + filings, compliance flags
 * - internal: the company's internals (cash, plans) — own departments
 * - full: the impartial white cell (Director, Environment)
 */
export const VisibilityClassSchema = z.enum(["public", "counterparty", "regulator", "internal", "full"]);

/** Atenos step names used visibly in code and UI (PROMPT §1, §2). */
export const PhaseSchema = z.enum([
  "BRIEFING",
  "ENTRY_SETUP",
  "CHOOSE_MOVE",
  "ACTORS_REACT",
  "UPDATE_WORLD",
  "COMPANY_RESPONDS",
  "NEXT_ROUND",
  "COMPARE",
]);

/** Generic sales channels (the engine branches on these; labels live in data). */
export const ChannelIdSchema = z.enum(["stores", "ecommerce", "click_collect", "b2b", "marketplace"]);

/** U4 honesty rule: qualitative plausibility label. */
export const PlausibilitySchema = z.enum(["high", "medium", "low"]);

/** U3 `wants`: an incentive/objective derived from data. */
export const ObjectiveSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** Relative weight 0..1. */
  weight: UnitSchema.optional(),
  /** World-state path or actor KPI key the objective is measured on. */
  metric: z.string().optional(),
  direction: z.enum(["maximize", "minimize", "maintain"]).optional(),
});
