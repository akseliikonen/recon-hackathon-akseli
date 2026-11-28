// The decision language: levers, lever actions, moves. (PROMPT §4.3; U2)
import { z } from "zod";
import { AssumptionSchema, MovePostureSchema } from "./common";

/** PROMPT §4.3. Every strategic decision is a combination of these levers. */
export const LeverIdSchema = z.enum([
  "capacity", // stores +/-, DC/warehouse, staff
  "location", // cities/regions
  "channel", // e-commerce, click&collect, B2B, marketplaces
  "price", // price index change, promotions, price matching
  "assortment", // categories, private label, services
  "marketing", // spend, campaigns, awareness
  "partnership", // JV, supplier deal, landlord deal, M&A
  "finance", // raise capital, freeze capex, budget reallocation
  "people", // hiring, wages, training, country management
  "operations", // logistics, supply chain, service level
  "timing", // accelerate, delay, wait for signal
  "exit", // pause, close stores, withdraw region
  "none", // keep current plan
]);

export const LeverParamValueSchema = z.union([z.number(), z.string(), z.array(z.string())]);

/**
 * PROMPT §4.3. `action` names the lever function in model/levers.ts
 * (e.g. "open_stores"); `params` are its arguments (e.g. { n: 3, city: "c1" }).
 */
export const LeverActionSchema = z.object({
  lever: LeverIdSchema,
  action: z.string(),
  params: z.record(z.string(), LeverParamValueSchema),
  timing: z.enum(["now", "next_quarter", "conditional"]),
  /** Free-text or ConditionExpr-as-text trigger for timing "conditional". */
  condition: z.string().optional(),
});

export const MoveSourceSchema = z.enum(["analyst", "player_custom", "player_edited", "default", "opportunity"]);

/** PROMPT §4.3 Move. */
export const MoveSchema = z.object({
  id: z.string(),
  title: z.string(),
  posture: MovePostureSchema,
  actions: z.array(LeverActionSchema),
  rationale: z.string(),
  source: MoveSourceSchema,
  description: z.string().optional(),
  /** Assumptions the move rests on (U2 underspecified decisions, feasibility). */
  assumptions: z.array(AssumptionSchema).optional(),
  /** Opportunity that prefilled this move, if any. */
  opportunityId: z.string().optional(),
});
