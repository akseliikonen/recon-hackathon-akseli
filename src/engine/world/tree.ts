// Game tree utilities. (PROMPT §4.5; U5 diffFromParent, U6 immutability + branch kinds)
//
// All functions are pure: they return a new GameTree and never mutate the input. Existing
// nodes are never changed after creation, except that a parent records its new child id.
import type { FutureWorld, GameTree, KpiKey, Kpis, Mechanism, Move, ReactionTree, StateDiff, TrajectoryStats, TreeNode, WorldState } from "../types";
import { FORBIDDEN_SEGMENTS, expandPattern, getAtPath } from "./paths";

export interface RootOptions {
  id?: string;
  /** Default: "round-<round>" (deterministic). */
  createdAt?: string;
  label?: string;
}

export interface ChildInput {
  state: WorldState;
  /** Default "outcome" (a child per (move, chosen world)). */
  kind?: TreeNode["kind"];
  moveTaken?: Move;
  worlds?: FutureWorld[];
  mechanisms?: Mechanism[];
  chosenWorldId?: string;
  /** Sim share of the chosen world; default: looked up in `worlds` by `chosenWorldId`, else 1. */
  simShare?: number;
  /** Estimated likelihood of the chosen world; default: looked up in `worlds`. */
  estimatedLikelihood?: number;
  /** Overrides parent.pathPlausibility × simShare. */
  pathPlausibility?: number;
  /** Default: computed with diffStates(parent.state, state). */
  diffFromParent?: StateDiff;
  createdAt?: string;
  label?: string;
  reactionTree?: ReactionTree;
  trajectoryStats?: TrajectoryStats;
  id?: string;
  /** Move `currentId` to the new child (default true). */
  select?: boolean;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function createRoot(state: WorldState, opts: RootOptions = {}): GameTree {
  const id = opts.id ?? "n0";
  const root: TreeNode = {
    id,
    parentId: null,
    round: state.meta.round,
    kind: "root",
    state: structuredClone(state),
    pathPlausibility: 1,
    createdAt: opts.createdAt ?? `round-${state.meta.round}`,
    childIds: [],
    ...(opts.label ? { label: opts.label } : {}),
  };
  return { gameId: state.meta.gameId, nodes: { [id]: root }, rootId: id, currentId: id };
}

export function getNode(tree: GameTree, nodeId: string): TreeNode {
  const n = Object.hasOwn(tree.nodes, nodeId) ? tree.nodes[nodeId] : undefined;
  if (!n) throw new Error(`Unknown tree node "${nodeId}"`);
  return n;
}

function nextNodeId(tree: GameTree): string {
  let i = Object.keys(tree.nodes).length;
  while (Object.hasOwn(tree.nodes, `n${i}`)) i++;
  return `n${i}`;
}

/** Adds a child node; returns a new tree (the input tree is untouched). */
export function addChild(tree: GameTree, parentId: string, input: ChildInput): { tree: GameTree; node: TreeNode } {
  const parent = getNode(tree, parentId);
  const id = input.id ?? nextNodeId(tree);
  if (FORBIDDEN_SEGMENTS.has(id)) throw new Error(`Invalid tree node id "${id}"`);
  if (Object.hasOwn(tree.nodes, id)) throw new Error(`Tree node "${id}" already exists`);
  const chosen = input.chosenWorldId ? input.worlds?.find((w) => w.id === input.chosenWorldId) : undefined;
  const simShare = input.simShare ?? chosen?.simShare ?? 1;
  const el = input.estimatedLikelihood ?? chosen?.estimatedLikelihood;
  const state = structuredClone(input.state);

  const node: TreeNode = {
    id,
    parentId,
    round: state.meta.round,
    kind: input.kind ?? "outcome",
    state,
    pathPlausibility: clamp01(input.pathPlausibility ?? parent.pathPlausibility * simShare),
    ...(el !== undefined ? { pathEstimatedLikelihood: clamp01((parent.pathEstimatedLikelihood ?? 1) * el) } : {}),
    diffFromParent: input.diffFromParent ? structuredClone(input.diffFromParent) : diffStates(parent.state, state),
    createdAt: input.createdAt ?? `round-${state.meta.round}`,
    childIds: [],
    ...(input.moveTaken ? { moveTaken: structuredClone(input.moveTaken) } : {}),
    ...(input.worlds ? { worlds: structuredClone(input.worlds) } : {}),
    ...(input.mechanisms ? { mechanisms: structuredClone(input.mechanisms) } : {}),
    ...(input.chosenWorldId ? { chosenWorldId: input.chosenWorldId } : {}),
    ...(input.reactionTree ? { reactionTree: structuredClone(input.reactionTree) } : {}),
    ...(input.trajectoryStats ? { trajectoryStats: structuredClone(input.trajectoryStats) } : {}),
    ...(input.label ? { label: input.label } : {}),
  };
  // Structural sharing: other nodes are reused as-is (they are never mutated).
  const nodes = { ...tree.nodes, [parentId]: { ...parent, childIds: [...parent.childIds, id] }, [id]: node };
  return { tree: { ...tree, nodes, currentId: input.select === false ? tree.currentId : id }, node };
}

export function setCurrent(tree: GameTree, nodeId: string): GameTree {
  getNode(tree, nodeId);
  return { ...tree, currentId: nodeId };
}

/** Nodes from the root to `nodeId` (inclusive). */
export function pathTo(tree: GameTree, nodeId: string): TreeNode[] {
  const out: TreeNode[] = [];
  const seen = new Set<string>();
  let cur: TreeNode | undefined = getNode(tree, nodeId);
  while (cur) {
    if (seen.has(cur.id)) throw new Error(`Cycle in tree at "${cur.id}"`);
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? getNode(tree, cur.parentId) : undefined;
  }
  return out;
}

/** Nodes without children, in insertion order. */
export function leaves(tree: GameTree): TreeNode[] {
  return Object.values(tree.nodes).filter((n) => n.childIds.length === 0);
}

export function childrenOf(tree: GameTree, nodeId: string): TreeNode[] {
  return getNode(tree, nodeId).childIds.map((id) => getNode(tree, id));
}

/** Existing child for (move, chosen world), so the same branch isn't created twice. */
export function findChild(tree: GameTree, parentId: string, moveId?: string, worldId?: string): TreeNode | undefined {
  return childrenOf(tree, parentId).find(
    (c) => (moveId === undefined || c.moveTaken?.id === moveId) && (worldId === undefined || c.chosenWorldId === worldId),
  );
}

// ---------------------------------------------------------------------------
// State diff (U5: computed, not written by the LLM)
// ---------------------------------------------------------------------------

type DiffValue = StateDiff["changes"][number]["from"];

/** Non-KPI paths compared by diffStates ("*" = every actor / share key). */
export const DIFF_PATHS = [
  "actors.*.posture",
  "actors.*.relationship",
  "actors.*.kpis.*",
  "market.priceLevelIndex",
  "market.sizeQ",
  "market.shares.*",
  "environment.season",
  "environment.regulatory.flags",
  "environment.media.sentiment",
  "environment.macro.*",
  "company.strategy.entryMode",
  "company.strategy.positioning",
  "company.strategy.channels",
] as const;

function asDiffValue(v: unknown): DiffValue {
  if (v === undefined || v === null) return null;
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return [...v];
  return JSON.stringify(v);
}

const same = (a: DiffValue, b: DiffValue) => JSON.stringify(a) === JSON.stringify(b);

function fmtNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return `${Math.round(n * 100) / 100}`;
}

export function diffStates(from: WorldState, to: WorldState): StateDiff {
  const kpis: StateDiff["kpis"] = [];
  for (const key of Object.keys(to.company.kpis) as KpiKey[]) {
    const a = from.company.kpis[key as keyof Kpis];
    const b = to.company.kpis[key as keyof Kpis];
    if (a === b) continue;
    kpis.push({ key, from: a, to: b, delta: b - a, ...(a !== 0 ? { deltaPct: ((b - a) / Math.abs(a)) * 100 } : {}) });
  }

  const changes: StateDiff["changes"] = [];
  const seen = new Set<string>();
  for (const pattern of DIFF_PATHS) {
    const paths = new Set([...expandPattern(from, pattern), ...expandPattern(to, pattern)].map((m) => m.path));
    for (const path of paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      const a = asDiffValue(getAtPath(from, path));
      const b = asDiffValue(getAtPath(to, path));
      if (!same(a, b)) changes.push({ path, from: a, to: b });
    }
  }

  const summary: string[] = [];
  const byImpact = [...kpis].sort((x, y) => Math.abs(y.deltaPct ?? 100) - Math.abs(x.deltaPct ?? 100));
  for (const k of byImpact.slice(0, 5)) {
    const pct = k.deltaPct !== undefined ? ` (${k.deltaPct >= 0 ? "+" : ""}${Math.round(k.deltaPct)}%)` : "";
    summary.push(`${k.key} ${k.delta >= 0 ? "+" : ""}${fmtNum(k.delta)}${pct}`);
  }
  for (const c of changes) {
    if (summary.length >= 8) break;
    const m = /^actors\.([^.]+)\.posture$/.exec(c.path);
    if (m) summary.push(`${to.actors[m[1]]?.name ?? m[1]}: ${c.from ?? "none"} → ${c.to ?? "none"}`);
    else if (c.path === "environment.regulatory.flags" && Array.isArray(c.from) && Array.isArray(c.to)) {
      const added = c.to.filter((x) => !(c.from as string[]).includes(x));
      const removed = (c.from as string[]).filter((x) => !(c.to as string[]).includes(x));
      summary.push(`regulatory flags${added.length ? ` +${added.join(", +")}` : ""}${removed.length ? ` −${removed.join(", −")}` : ""}`);
    } else if (c.path === "environment.season") summary.push(`season ${c.from} → ${c.to}`);
  }
  return { kpis, changes, summary };
}
