// Branching and decision support around the round pipeline (PROMPT §2, §7 chooseOutcome; U1, U2, U5, U6).
import { agentRng, createAgentRegistry, runAgent, type AgentContext } from "../agents";
import { buildInitialState, createRoot, getNode, addChild } from "../world";
import { updateOpportunities } from "../opportunities";
import type { LlmClient } from "../llm/client";
import type { Briefing, FutureWorld, GameContext, GameTree, Move, Opportunity, AnalystOpportunity, AssumptionLike, TreeNode, WorldState } from "./gameTypes";
import { postMoveState } from "./runRound";
import { simulateTrajectory } from "./simulate";

export interface GameDeps {
  llm: LlmClient;
}

const ctxOf = <I>(game: GameContext, state: WorldState, input: I, move?: Move, nodeId?: string): AgentContext<I> => ({ game, state, input, move, nodeId });

/** U2 "No intervention". */
export function keepPlanMove(state: WorldState): Move {
  return {
    id: `keep-r${state.meta.round}`,
    title: "Keep current plan",
    posture: "wait",
    actions: [{ lever: "none", action: "keep_plan", params: {}, timing: "now" }],
    rationale: "No intervention: see how the world develops with the current strategy.",
    source: "default",
  };
}

export async function newGame(game: GameContext, seed: number | string, strategicQuestion: string | undefined, deps: GameDeps): Promise<{ tree: GameTree; briefing: Briefing }> {
  const state = buildInitialState(game, seed, strategicQuestion);
  const registry = createAgentRegistry(game, state);
  const b = await runAgent(registry.briefing, ctxOf(game, state, undefined), deps.llm, agentRng(state, "briefing"));
  return { tree: createRoot(state), briefing: b.output };
}

export async function suggestMoves(state: WorldState, game: GameContext, deps: GameDeps): Promise<{ moves: Move[]; opportunities: (Opportunity | AnalystOpportunity)[] }> {
  const registry = createAgentRegistry(game, state);
  const r = await runAgent(registry.analyst.suggest, ctxOf(game, state, { count: 4 }), deps.llm, agentRng(state, "analyst_suggest"));
  const moves = [...r.output.moves];
  if (!moves.some((m) => m.actions.every((a) => a.lever === "none"))) moves.push(keepPlanMove(state));
  return { moves, opportunities: [...state.opportunities, ...r.output.opportunities] };
}

export async function parseMove(state: WorldState, text: string, game: GameContext, deps: GameDeps) {
  const registry = createAgentRegistry(game, state);
  const r = await runAgent(registry.analyst.parse, ctxOf(game, state, { text }), deps.llm, agentRng(state, "analyst_parse"));
  const { move, interpretation, warnings, requiredAssumptions } = r.output;
  return { move, interpretation, warnings: [...warnings, ...r.warnings], requiredAssumptions };
}

export interface ChooseResult {
  tree: GameTree;
  childNode: TreeNode;
  opportunities: Opportunity[];
  suggestedMoves: Move[];
}

/** Applies the chosen world exactly as sampled, closes the round, adds an immutable child (U6). */
export async function chooseWorld(tree: GameTree, nodeId: string, move: Move, worlds: FutureWorld[], worldId: string, game: GameContext, deps: GameDeps): Promise<ChooseResult> {
  const node = getNode(tree, nodeId);
  const world = worldId === "worst" ? worlds.find((w) => w.isCriticalRisk) ?? worlds[worlds.length - 1] : worlds.find((w) => w.id === worldId);
  if (!world) throw new Error(`Unknown world "${worldId}"`);
  const pm = postMoveState(node, move, game);
  const surprises = (world.surpriseIds ?? []).map((id) => ({ id, title: id, effects: world.effects.filter((e) => e.source === `surprise:${id}`) }));
  const macroDrift = world.effects.filter((e) => e.source === "macro");
  const sim = simulateTrajectory(pm.state, { reactions: world.reactions, surprises, macroDrift }, game);
  let next = structuredClone(sim.next);
  next.meta.originMoveId = move.id;
  next.meta.horizonRounds = (node.state.meta.horizonRounds ?? 0) + 1;
  next.causalTimeline = [...node.state.causalTimeline, ...world.causalTimeline];
  next.mechanisms = (node.mechanisms ?? []).filter((m) => world.mechanismIds.includes(m.id));
  for (const a of (world.assumptions ?? []) as AssumptionLike[]) if (!next.company.assumptions.some((x) => x.id === a.id)) next.company.assumptions.push(a);

  const opp = updateOpportunities(node.state, next, game);
  next = opp.state;

  const registry = createAgentRegistry(game, next);
  const scribe = await runAgent(registry.scribe, ctxOf(game, next, { prevState: node.state, move, world: { id: world.id, title: world.title, reactions: world.reactions } }, move, nodeId), deps.llm, agentRng(next, "scribe", 0, nodeId));
  next.memory = { summary: scribe.output.summary, lastRounds: [...next.memory.lastRounds, scribe.output.digest].slice(-2) };
  for (const [id, memo] of Object.entries(scribe.output.actorMemos)) if (Object.hasOwn(next.actors, id)) next.actors[id].memo = memo;
  next.tripwires = scribe.output.tripwires;

  const sugg = await suggestMoves(next, game, deps);
  next.nextActions = sugg.moves;
  const added = addChild(tree, nodeId, { state: next, moveTaken: move, worlds, mechanisms: node.mechanisms, chosenWorldId: world.id, label: world.title });
  return { tree: added.tree, childNode: added.node, opportunities: opp.created, suggestedMoves: sugg.moves };
}
