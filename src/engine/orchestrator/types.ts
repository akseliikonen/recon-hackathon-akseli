// Dependency and option types of the deterministic futures pipeline (U4 steps 2–5).
//
// The agent team (src/engine/agents/**) is injected: every LLM-backed step is an optional async
// function on `FuturesDeps.agents`. Missing agents fall back to deterministic text, so the
// pipeline also runs (and is tested) with no agents at all. An agent call returns the same shape
// as `runAgent` ({ output, trace?, warnings? }), so the controller can wire
// `(input) => runAgent(def, buildCtx(input), llm, rng)` directly.
import type {
  AgentTraceStep,
  Clock,
  FutureWorld,
  GameContext,
  Mechanism,
  Move,
  PatternDiscovery,
  RedTeam,
  ReactionTree,
  ScenarioNarratives,
  Trajectory,
  TrajectoryStats,
  WorldState,
} from "../types";

/** What an injected agent call returns (mirrors agents/runAgent). */
export interface AgentCallResult<T> {
  output: T;
  trace?: AgentTraceStep;
  warnings?: string[];
}

export type AgentCall<I, O> = (input: I) => Promise<AgentCallResult<O>>;

/** U4 step 3: the LLM titles/explains the statistically found mechanisms (1 call). */
export interface ExplainMechanismsInput {
  /** State after the move (what the agents reacted to). */
  state: WorldState;
  move: Move;
  /** Deterministic mechanisms (ids, chains, frequencies are fixed; only text may change). */
  mechanisms: Mechanism[];
  divergenceFactors: string[];
  stats: TrajectoryStats;
  gameCtx: GameContext;
}

/** U4 step 4: the LLM writes the narratives of the selected worlds (1 call). Numbers are fixed. */
export interface NarrateWorldsInput {
  state: WorldState;
  move: Move;
  worlds: FutureWorld[];
  mechanisms: Mechanism[];
  gameCtx: GameContext;
}

/** Optional Red Team review of the selection (pre-mortem). Not counted in the default budget. */
export interface RedTeamInput {
  state: WorldState;
  move: Move;
  worlds: FutureWorld[];
  mechanisms: Mechanism[];
  stats: TrajectoryStats;
  /** Deterministic optimism flags already raised by redTeam.ts. */
  optimismFlags: string[];
  gameCtx: GameContext;
}

export interface FuturesAgents {
  explainMechanisms?: AgentCall<ExplainMechanismsInput, PatternDiscovery>;
  narrateWorlds?: AgentCall<NarrateWorldsInput, ScenarioNarratives>;
  redTeam?: AgentCall<RedTeamInput, RedTeam>;
}

export interface FuturesDeps {
  agents?: FuturesAgents;
  /** Injected clock for trace timestamps; default = deterministic step counter. */
  clock?: Clock;
}

export interface GenerateFuturesOptions {
  /** Monte Carlo trajectories (default DEFAULTS.trajectories = 300). */
  trajectories?: number;
  /** Beam width (default DEFAULTS.beamWidth). */
  beamWidth?: number;
  /** Beam depth in levels = waves + surprise roll (default DEFAULTS.beamDepth). */
  beamDepth?: number;
  /** Worlds to select (default DEFAULTS.worlds, clamped to minWorlds..maxWorlds). */
  worlds?: number;
  /**
   * "Generate more futures": a new sample seed on the same reaction tree. Part of every random
   * stream key; 0 (default) = the first sample. Same node + same resampleSeed ⇒ same streams (U6).
   */
  resampleSeed?: number | string;
  /** Game seed for the common random numbers; default node.state.meta.seed. */
  seed?: number | string;
  /**
   * The state after the move's deterministic lever effects (runRound step 1, plus research
   * events). Default: applyMove(node.state, move) with the real applyEffects.
   */
  postMoveState?: WorldState;
  /** Worlds already shown for this decision ("more futures" avoids repeating them). */
  previousWorlds?: FutureWorld[];
  /** Return the sampled trajectories too (tests / debugging; large payload). */
  includeTrajectories?: boolean;
}

export interface FuturesResult {
  worlds: FutureWorld[];
  mechanisms: Mechanism[];
  trajectoryStats: TrajectoryStats;
  /** System steps of the pipeline (sampler, patterns, selection, red team, calibrator, narratives). */
  agentTrace: AgentTraceStep[];
  warnings: string[];
  trajectories?: Trajectory[];
}

/** moreFutures returns the runRound shape (reactionTree echoed back unchanged). */
export interface MoreFuturesResult extends FuturesResult {
  reactionTree: ReactionTree;
}
