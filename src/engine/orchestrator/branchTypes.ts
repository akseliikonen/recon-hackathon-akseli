// Injected dependencies + result shapes of the branching / game-setup core (Task 8 part A).
//
// The agent team (Scribe, Strategy Analyst, Briefing agent) is wired in later (Task 8 part B):
// everything agent-dependent arrives through these function types, so this module never
// imports src/engine/agents. Tests use small deterministic stand-ins.
import type {
  AnalystOpportunity,
  Briefing,
  Clock,
  FutureWorld,
  GameContext,
  GameTree,
  Mechanism,
  Move,
  Opportunity,
  ReactionTree,
  Scribe,
  StateDiff,
  TrajectoryStats,
  TreeNode,
  WorldState,
} from "../types";
import type { ProviderSet } from "../data/providers";

// ---------------------------------------------------------------------------
// chooseWorld
// ---------------------------------------------------------------------------

/** What the Scribe gets after the chosen world has been applied and the round closed. */
export interface ScribeRequest {
  /** State after the chosen world + round close (already in the next quarter). */
  state: WorldState;
  /** The decision-point state (parent node). */
  prevState: WorldState;
  /** The move as applied (normalised). */
  move: Move;
  world: FutureWorld;
  ctx: GameContext;
}

/** Scribe agent: memory compression, actor memos, tripwire maintenance (output = ScribeSchema). */
export type ScribeFn = (req: ScribeRequest) => Promise<Scribe> | Scribe;

export interface SuggestMovesRequest {
  state: WorldState;
  ctx: GameContext;
  /** Previous decision point (the Analyst sees the state diff, PROMPT §8 mechanism 2). */
  prevState?: WorldState;
  diff?: StateDiff;
}

export interface SuggestMovesResult {
  /** 3–5 moves across ≥ 3 postures (+ "keep current plan"). */
  moves: Move[];
  /** Analyst-generated opportunities/threats (0–3); rule-based ones come from the engine. */
  opportunities?: (Opportunity | AnalystOpportunity)[];
  warnings?: string[];
}

/** Strategy Analyst "suggest" (contract: `suggestMoves(state, gameCtx, deps)`), adapted to one request object. */
export type SuggestMovesFn = (req: SuggestMovesRequest) => Promise<SuggestMovesResult> | SuggestMovesResult;

export interface BranchAgents {
  scribe: ScribeFn;
  suggestMoves: SuggestMovesFn;
}

export interface BranchDeps {
  agents: BranchAgents;
  /** Optional injected clock for createdAt; default derives it from the round. */
  clock?: Clock;
}

/** Round-run artefacts kept on the child node (all optional). */
export interface ChooseWorldExtras {
  mechanisms?: Mechanism[];
  reactionTree?: ReactionTree;
  trajectoryStats?: TrajectoryStats;
}

export interface ChooseWorldResult {
  /** The tree with the new child (existing nodes unchanged except parent.childIds / currentId). */
  tree: GameTree;
  childNode: TreeNode;
  /** Opportunities/threats CREATED by this step (rule engine + analyst); all open ones are on childNode.state. */
  opportunities: Opportunity[];
  suggestedMoves: Move[];
  warnings: string[];
  /** True when an identical (move, world) branch already existed and was reused. */
  reused: boolean;
}

// ---------------------------------------------------------------------------
// newGame
// ---------------------------------------------------------------------------

export interface BriefingRequest {
  state: WorldState;
  ctx: GameContext;
  /** Deterministic template briefing (the mock); the agent may rewrite headline/narrative. */
  template: Briefing;
}

/** Briefing agent (PROMPT §6): returns the Phase 0 narrative (BriefingSchema). */
export type BriefingFn = (req: BriefingRequest) => Promise<Briefing> | Briefing;

export interface NewGameDeps {
  /** Default: file providers over data/bundle.ts. */
  providers?: ProviderSet;
  agents?: { briefing?: BriefingFn };
  clock?: Clock;
}
