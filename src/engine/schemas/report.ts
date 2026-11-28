// Detailed report shapes: a superset of the API `ReportSchema` (schemas/api.ts) that the report builder
// returns. Every field of the API Report is present with the same meaning, so a `ReportDetail` is
// assignable to `Report`; the extras carry the "where it broke" markers, plausibility ranges, the
// critical-risk-world robustness evidence and structured counterfactuals. (PROMPT §2 Phase 3; U6, U8)
//
// Honesty rule: no field or label here uses the word "probability". Path figures are
// `pathPlausibility` (frequency within generated simulations, uncalibrated) and, where available,
// the calibrator's `estimatedLikelihood`.
import { z } from "zod";
import { CompareSchema, MemoSchema, ReportSchema } from "./api";
import { UnitSchema } from "./common";

export const BreakKindSchema = z.enum(["cash_negative", "kpi_threshold", "tripwire_tripped", "home_market_strain"]);

/** "Where it broke": the first round a KPI crosses a threshold / a tripwire trips / cash goes below zero. */
export const BreakMarkerSchema = z.object({
  kind: BreakKindSchema,
  nodeId: z.string(),
  round: z.number().int(),
  quarterLabel: z.string(),
  reason: z.string(),
  /** KPI key or world-state path involved, if any. */
  kpi: z.string().optional(),
});

/** Range instead of a point value where the evidence is weak (sim share vs calibrated estimate). */
export const PlausibilityRangeSchema = z.object({
  low: UnitSchema,
  high: UnitSchema,
  basis: z.enum(["sim_share_vs_estimate", "sim_share_only"]),
});

/** One critical-risk world a path was exposed to, and how the path held up in it. */
export const CriticalWorldResultSchema = z.object({
  /** Node (decision outcome) whose world list contains the world. */
  nodeId: z.string(),
  worldId: z.string(),
  title: z.string(),
  simShare: UnitSchema,
  /** True when this is the world the path actually took. */
  chosen: z.boolean(),
  /** 0..1, 1 = holds up well. Mix of the worst and the mean of liquidity / earnings / home-market strain. */
  holdsUp: UnitSchema,
  cash: z.number().optional(),
  ebitQ: z.number().optional(),
  homeMarketStrain: z.number().optional(),
});

export const PathDetailSchema = CompareSchema.shape.paths.element.extend({
  /** Move titles along the path, e.g. "Open 6 stores -> Add click and collect". */
  title: z.string(),
  pathPlausibilityRange: PlausibilityRangeSchema,
  /** Fixed label so the UI and exports never show this as a calibrated forecast. */
  plausibilityLabel: z.string(),
  breaks: z.array(BreakMarkerSchema),
  criticalWorlds: z.array(CriticalWorldResultSchema),
});

/** U6 counterfactual between two paths, measured at the same elapsed round. */
export const CounterfactualSchema = z.object({
  sharedNodeId: z.string(),
  sharedRound: z.number().int(),
  leafA: z.string(),
  leafB: z.string(),
  /** False when both branches took the same move and only the drawn world differs. */
  differentDecision: z.boolean(),
  moveA: z.string().optional(),
  moveB: z.string().optional(),
  /** Rounds after the shared node at which the KPIs were compared. */
  horizonRounds: z.number().int(),
  kpiDeltas: z.array(z.object({ kpi: z.string(), a: z.number(), b: z.number(), delta: z.number() })),
  statements: z.array(z.string()),
});

export const CompareDetailSchema = CompareSchema.extend({
  paths: z.array(PathDetailSchema),
  counterfactuals: z.array(CounterfactualSchema),
});

export const ReportDetailSchema = ReportSchema.extend({
  compare: CompareDetailSchema,
  memo: MemoSchema,
  /** Method and honesty notes included in the export. */
  notes: z.array(z.string()),
});

export type BreakKind = z.infer<typeof BreakKindSchema>;
export type BreakMarker = z.infer<typeof BreakMarkerSchema>;
export type PlausibilityRange = z.infer<typeof PlausibilityRangeSchema>;
export type CriticalWorldResult = z.infer<typeof CriticalWorldResultSchema>;
export type PathDetail = z.infer<typeof PathDetailSchema>;
export type Counterfactual = z.infer<typeof CounterfactualSchema>;
export type CompareDetail = z.infer<typeof CompareDetailSchema>;
export type ReportDetail = z.infer<typeof ReportDetailSchema>;
