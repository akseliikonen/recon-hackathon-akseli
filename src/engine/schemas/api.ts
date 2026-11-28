// Shapes shared by the orchestrator, the API and the UI. (PROMPT §2 Phase 1/3, §11; U8, U11)
import { z } from "zod";
import { AssumptionSchema, ConfidenceSchema } from "./common";
import { LeverActionSchema } from "./move";
import { AgentTraceStepSchema } from "./agents";
import {
  FutureWorldSchema,
  ReactionTreeSchema,
  TrajectoryStatsSchema,
} from "./futures";
import { KpisSchema, MechanismSchema, TripwireSchema } from "./world";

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
