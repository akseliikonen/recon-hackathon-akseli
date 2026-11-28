// Condition expressions, trigger rules, opportunity templates. (PROMPT §8; U3 actor triggers)
import { z } from "zod";
import { MovePostureSchema } from "./common";
import { LeverActionSchema, LeverIdSchema } from "./move";

export const ComparatorSchema = z.enum(["<", "<=", ">", ">=", "==", "!=", "contains"]);

export type Comparator = z.infer<typeof ComparatorSchema>;
export type ConditionValue = number | string | boolean;

/**
 * Safe condition language (no eval), evaluated by world/conditions.ts.
 *
 * Paths are dotted world-state paths. A `*` segment matches any key (the leaf is
 * true if ANY match satisfies it; the matching key is bound as `{key}` for
 * templates). `$self` is replaced by the evaluating actor's id (actor triggers).
 *
 * - compare:   { path, op, value, measure? }   measure "value" (default) compares the
 *              current value; "delta" = current − previous; "deltaPct" = (current −
 *              previous) / |previous| × 100. delta/deltaPct are false without a previous state.
 * - changedBy: { path, changedBy }  true if delta ≥ changedBy (changedBy > 0) or
 *              delta ≤ changedBy (changedBy < 0).
 * - changedTo: { path, changedTo }  true if previous ≠ changedTo and current == changedTo.
 * - all / any / not combinators.
 */
export type ConditionExpr =
  | { path: string; op: Comparator; value: ConditionValue; measure?: "value" | "delta" | "deltaPct" }
  | { path: string; changedBy: number }
  | { path: string; changedTo: ConditionValue }
  | { all: ConditionExpr[] }
  | { any: ConditionExpr[] }
  | { not: ConditionExpr };

const ConditionValueSchema = z.union([z.number(), z.string(), z.boolean()]);

export const ConditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z.union([
    z.object({
      path: z.string(),
      op: ComparatorSchema,
      value: ConditionValueSchema,
      measure: z.enum(["value", "delta", "deltaPct"]).optional(),
    }),
    z.object({ path: z.string(), changedBy: z.number() }),
    z.object({ path: z.string(), changedTo: ConditionValueSchema }),
    z.object({ all: z.array(ConditionExprSchema) }),
    z.object({ any: z.array(ConditionExprSchema) }),
    z.object({ not: ConditionExprSchema }),
  ]),
);

/**
 * What a trigger rule creates. `title`/`description` may contain placeholders
 * filled by the opportunity engine: {key} (wildcard match), {actorName}, {value}, {season}.
 */
export const OpportunityTemplateSchema = z.object({
  kind: z.enum(["opportunity", "threat"]),
  title: z.string(),
  description: z.string(),
  suggestedLevers: z.array(LeverIdSchema),
  urgency: z.literal([1, 2, 3]),
  /** Opportunity expires this many rounds after creation (omitted = no expiry). */
  expiresInRounds: z.number().int().min(1).optional(),
  /** Prefilled move skeleton shown when the player selects the opportunity. */
  prefill: z
    .object({
      title: z.string(),
      posture: MovePostureSchema,
      actions: z.array(LeverActionSchema),
    })
    .optional(),
  /** True = forces a decision (e.g. financing gate). */
  forcesDecision: z.boolean().optional(),
});

/** PROMPT §8: `{ id, when: ConditionExpr, create: OpportunityTemplate }`. */
export const TriggerRuleSchema = z.object({
  id: z.string(),
  description: z.string().optional(),
  when: ConditionExprSchema,
  create: OpportunityTemplateSchema,
  /** Do not fire again within this many rounds. */
  cooldownRounds: z.number().int().min(0).optional(),
  /** Fire at most once per game path. */
  once: z.boolean().optional(),
});

/**
 * U3 `triggers`: what makes an actor react. Used by the Director (and mocks) to
 * decide activation; data, not code.
 */
export const ActorTriggerSchema = z.object({
  id: z.string(),
  when: ConditionExprSchema,
  reason: z.string(),
  /** 1 = must activate, 3 = low priority. */
  priority: z.literal([1, 2, 3]),
});
