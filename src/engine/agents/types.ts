// Agent team contracts (PROMPT §6; U3 common agent interface). Pure TypeScript, no I/O.
import type { ZodType } from "zod";
import type { Rng } from "../rng";
import type { ViewerType } from "../world/visibility";
import type {
  AgentGroup,
  AgentTraceStep,
  Clock,
  GameContext,
  ModelTier,
  Move,
  Phase,
  Retriever,
  WorldState,
} from "../types";

/** The 13 roles of PROMPT §6 (competitor agents share one role, one agent per competitor). */
export type AgentRole =
  | "director"
  | "briefing"
  | "analyst"
  | "competitor"
  | "customer_demand"
  | "channel_partners"
  | "regulator_public"
  | "cfo"
  | "operations"
  | "people"
  | "environment"
  | "red_team"
  | "scribe";

export interface AgentPrompt {
  system: string;
  user: string;
}

/** Who a prompt is written for: every external actor sees only `visibleStateFor` output (U3). */
export interface Viewer {
  type: ViewerType;
  actorId: string;
}

/** Everything an agent run needs. `state` is the full world; prompt builders filter it per viewer. */
export interface AgentContext<I = unknown> {
  game: GameContext;
  state: WorldState;
  /** Role-specific input (actors to play, candidate worlds, free text, ...). */
  input: I;
  /** Reaction wave (0-based); 0 for non-wave steps. */
  wave?: number;
  /** The move being tested (filtered to its public face for external actors). */
  move?: Move;
  /** Defaults to `createRetriever(game)`. */
  retriever?: Retriever;
  /** Injected clock for deterministic trace timestamps. */
  clock?: Clock;
  /** Decision-point node id (trace ids, RNG keys). */
  nodeId?: string;
  /** Retriever slices per prompt (default 6). */
  maxSnippets?: number;
}

export interface FinalizeInfo<O> {
  /** Where the output came from before finalizing. */
  source: "live" | "mock";
  /** Lazily computed seeded mock output (used to fill gaps in live output). */
  fallback: () => O;
}

export interface AgentSummary {
  summary: string;
  effectsCount: number;
  actorIds?: string[];
  reactsTo?: string[];
}

/**
 * Interface contract (global-context "Agents"):
 * `{ id, role, group, tier, scope, buildPrompt(ctx), outputSchema, mock(ctx, rng) }`
 * plus `finalize` (scope filter + normalisation applied to live AND mock output) and `describe` (trace).
 */
export interface AgentDef<I = unknown, O = unknown> {
  id: string;
  role: AgentRole;
  /** Display name, e.g. "Competitor: <name>". */
  title: string;
  group: AgentGroup;
  tier: ModelTier;
  /** Allowed effect path patterns (world/paths.ts scope syntax; `$self` = the actor played). */
  scope: readonly string[];
  phase: Phase;
  outputSchema: ZodType<O>;
  /** Actor ids this agent plays (actor agents only). */
  actorIds?: readonly string[];
  buildPrompt(ctx: AgentContext<I>): AgentPrompt;
  mock(ctx: AgentContext<I>, rng: Rng): O;
  finalize?(output: O, ctx: AgentContext<I>, info: FinalizeInfo<O>): { output: O; warnings: string[] };
  describe(output: O, ctx: AgentContext<I>): AgentSummary;
}

export type AgentMode = AgentTraceStep["mode"];

export interface AgentRunResult<O> {
  output: O;
  trace: AgentTraceStep;
  warnings: string[];
  mode: AgentMode;
  /** ReactionTreeEntry.source equivalent. */
  source: "llm" | "mock" | "fallback";
}

/** Any agent def, for registries and lists. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAgentDef = AgentDef<any, any>;
