// Report part 1: compare paths. (PROMPT §2 Phase 3; U6 counterfactuals, U8 robustness)
//
// Deterministic: no randomness, no clock. Everything is derived from the tree (node states,
// mechanisms, worlds, tripwire statuses). Honesty rule: figures are called plausibility
// (frequency within generated simulations, uncalibrated), never "probability".
import type { FutureWorld, GameContext, GameTree, Kpis, Mechanism, Opportunity, TreeNode } from "../types";
import type {
  BreakMarker,
  CompareDetail,
  Counterfactual,
  CriticalWorldResult,
  PathDetail,
  PlausibilityRange,
} from "../schemas/report";
import { getAtPath } from "../world/paths";
import { getNode, pathTo } from "../world/tree";

export const PLAUSIBILITY_LABEL = "PATH PLAUSIBILITY (UNCALIBRATED): frequency within generated simulations, not a calibrated forecast.";

/** Relative band used when only a sim share exists (weak evidence -> show a range, not a point). */
export const RANGE_BAND = 0.3;
/** Weight of the worst critical-risk world vs the mean when scoring robustness (U8: not only the average). */
export const WORST_WEIGHT = 0.6;
const MAX_STRENGTHEN = 6;

/** KPIs compared in counterfactual statements. */
const COMPARE_KPIS = ["revenueQ", "ebitQ", "cash", "marketSharePct", "storesOpen", "homeMarketStrain"] as const satisfies readonly (keyof Kpis)[];

export interface PathAnalysis {
  leafId: string;
  label: string;
  nodes: TreeNode[];
  detail: PathDetail;
  mechanisms: Mechanism[];
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const round3 = (x: number) => Math.round(x * 1000) / 1000;
export const pct = (x: number) => `${Math.round(x * 100)}%`;

export function fmtNum(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return `${Math.round(n * 100) / 100}`;
}

export function pathLabel(index: number): string {
  return index < 26 ? `Path ${String.fromCharCode(65 + index)}` : `Path ${index + 1}`;
}

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const k = key(it);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

/** All mechanisms seen along a path (node mechanisms + state mechanisms), de-duplicated by id. */
export function pathMechanisms(nodes: TreeNode[]): Mechanism[] {
  return uniqueBy(
    nodes.flatMap((n) => [...(n.mechanisms ?? []), ...n.state.mechanisms]),
    (m) => m.id,
  );
}

function metricValue(node: TreeNode, metric: string): number | undefined {
  const kpis = node.state.company.kpis as Record<string, number>;
  if (Object.hasOwn(kpis, metric)) return kpis[metric];
  const v = getAtPath(node.state, metric);
  return typeof v === "number" ? v : undefined;
}

const BREAK_ORDER: Record<BreakMarker["kind"], number> = { cash_negative: 0, tripwire_tripped: 1, kpi_threshold: 2, home_market_strain: 3 };

/** First round a KPI crosses a threshold / a tripwire trips / cash < 0 / the home market slips. */
export function findBreaks(nodes: TreeNode[], mechanisms: Mechanism[]): BreakMarker[] {
  const out: BreakMarker[] = [];
  const mk = (kind: BreakMarker["kind"], node: TreeNode, reason: string, kpi?: string): BreakMarker => ({
    kind,
    nodeId: node.id,
    round: node.round,
    quarterLabel: node.state.meta.quarterLabel,
    reason,
    ...(kpi ? { kpi } : {}),
  });
  const done = new Set<string>();
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    const k = node.state.company.kpis;
    const pk = prev.state.company.kpis;
    if (!done.has("cash") && k.cash < 0 && pk.cash >= 0) {
      done.add("cash");
      out.push(mk("cash_negative", node, `Cash falls below zero (${fmtNum(k.cash)}) in ${node.state.meta.quarterLabel}.`, "cash"));
    }
    if (!done.has("strain") && k.homeMarketStrain > 1 && pk.homeMarketStrain <= 1) {
      done.add("strain");
      out.push(mk("home_market_strain", node, `Home-market strain exceeds 1.0 (${k.homeMarketStrain.toFixed(2)}): the home market starts to slip.`, "homeMarketStrain"));
    }
    for (const tw of node.state.tripwires) {
      const was = prev.state.tripwires.find((t) => t.id === tw.id);
      if (tw.status === "tripped" && was?.status !== "tripped" && !done.has(`tw:${tw.id}`)) {
        done.add(`tw:${tw.id}`);
        out.push(mk("tripwire_tripped", node, `Tripwire tripped: ${tw.signal} (threshold ${tw.threshold}).`, tw.id));
      }
    }
    for (const m of mechanisms) {
      for (const [ti, t] of (m.thresholds ?? []).entries()) {
        const id = `th:${m.id}:${ti}`;
        if (done.has(id)) continue;
        const v = metricValue(node, t.metric);
        const pv = metricValue(prev, t.metric);
        if (v === undefined) continue;
        const crossed = (x: number) => (t.direction === "below" ? x < t.value : x > t.value);
        if (crossed(v) && (pv === undefined || !crossed(pv))) {
          done.add(id);
          out.push(mk("kpi_threshold", node, `${t.metric} ${t.direction === "below" ? "below" : "above"} ${fmtNum(t.value)} (now ${fmtNum(v)}): ${t.description}`, t.metric));
        }
      }
    }
  }
  return out.sort((a, b) => a.round - b.round || BREAK_ORDER[a.kind] - BREAK_ORDER[b.kind]);
}

function worldKpis(world: FutureWorld, node: TreeNode, parent: TreeNode): Kpis {
  if (world.id === node.chosenWorldId) return node.state.company.kpis;
  return { ...parent.state.company.kpis, ...world.kpiPreview };
}

/** 0..1: how well a path holds up in one world. Mix of the worst and the mean component (liquidity, earnings, strain). */
export function holdsUpScore(kpis: Kpis, cashBefore: number): number {
  const liquidity = kpis.cash < 0 ? 0 : clamp01(kpis.cash / Math.max(cashBefore, 1));
  const earnings = kpis.ebitQ >= 0 ? 1 : clamp01(1 + kpis.ebitQ / Math.max(kpis.revenueQ, Math.abs(kpis.ebitQ), 1));
  const strain = kpis.homeMarketStrain <= 1 ? 1 : clamp01(1 - (kpis.homeMarketStrain - 1) / 0.5);
  const parts = [liquidity, earnings, strain];
  const min = Math.min(...parts);
  const mean = parts.reduce((s, x) => s + x, 0) / parts.length;
  return round3(0.5 * min + 0.5 * mean);
}

/** Critical-risk worlds generated at the decisions this path took (chosen or not). */
export function criticalWorldResults(nodes: TreeNode[]): CriticalWorldResult[] {
  const out: CriticalWorldResult[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    const parent = nodes[i - 1];
    for (const w of node.worlds ?? []) {
      if (!w.isCriticalRisk && w.kind !== "critical_risk") continue;
      const k = worldKpis(w, node, parent);
      out.push({
        nodeId: node.id,
        worldId: w.id,
        title: w.title,
        simShare: w.simShare,
        chosen: w.id === node.chosenWorldId,
        holdsUp: holdsUpScore(k, parent.state.company.kpis.cash),
        cash: k.cash,
        ebitQ: k.ebitQ,
        homeMarketStrain: k.homeMarketStrain,
      });
    }
  }
  return out;
}

/** U8 robustness: 0.6 * worst critical world + 0.4 * mean of critical worlds; undefined if the path met none. */
export function robustnessOf(results: CriticalWorldResult[]): number | undefined {
  if (results.length === 0) return undefined;
  const scores = results.map((r) => r.holdsUp);
  const min = Math.min(...scores);
  const mean = scores.reduce((s, x) => s + x, 0) / scores.length;
  return round3(WORST_WEIGHT * min + (1 - WORST_WEIGHT) * mean);
}

export function plausibilityRange(leaf: TreeNode): PlausibilityRange {
  const a = leaf.pathPlausibility;
  const b = leaf.pathEstimatedLikelihood;
  if (b !== undefined) return { low: round3(Math.min(a, b)), high: round3(Math.max(a, b)), basis: "sim_share_vs_estimate" };
  return { low: round3(a * (1 - RANGE_BAND)), high: round3(Math.min(1, a * (1 + RANGE_BAND))), basis: "sim_share_only" };
}

export function pathTitle(nodes: TreeNode[]): string {
  const titles = nodes.flatMap((n) => (n.moveTaken ? [n.moveTaken.title] : []));
  return titles.length ? titles.join(" → ") : "Current plan (no moves)";
}

function strengthening(nodes: TreeNode[], mechanisms: Mechanism[], breaks: BreakMarker[], crit: CriticalWorldResult[], worlds: FutureWorld[]): string[] {
  const out: string[] = [];
  const risks = mechanisms
    .filter((m) => m.kind !== "opportunity")
    .sort((a, b) => b.frequency - a.frequency || a.id.localeCompare(b.id))
    .slice(0, 3);
  for (const m of risks) {
    const first = m.chain[0];
    const second = m.chain[1];
    const last = m.chain[m.chain.length - 1];
    const th = m.thresholds?.[0];
    out.push(
      `Interrupt "${m.title}" at its first link ("${first}" → "${second}") before it reaches "${last}"; it shows up in ${pct(m.frequency)} of simulations.` +
        (th ? ` Watch ${th.metric} ${th.direction === "below" ? "below" : "above"} ${fmtNum(th.value)}.` : ""),
    );
  }
  for (const b of breaks) {
    if (b.kind === "cash_negative") out.push(`Stage capex or arrange a financing backstop before ${b.quarterLabel}, where cash goes below zero.`);
    else if (b.kind === "tripwire_tripped") out.push(`Pre-agree the response to the tripwire that trips in ${b.quarterLabel}: ${b.reason}`);
    else if (b.kind === "home_market_strain") out.push(`Cap management load and capex so home-market strain stays below 1.0 (it passes 1.0 in ${b.quarterLabel}).`);
  }
  const leaf = nodes[nodes.length - 1];
  const opps: Opportunity[] = [...leaf.state.opportunities].sort((a, b) => b.urgency - a.urgency || a.id.localeCompare(b.id));
  for (const o of opps.filter((x) => x.kind === "opportunity").slice(0, 2)) {
    out.push(`Prepare to use the opening "${o.title}"${o.suggestedLevers.length ? ` (levers: ${o.suggestedLevers.join(", ")})` : ""}.`);
  }
  for (const o of opps.filter((x) => x.kind === "threat").slice(0, 2)) {
    out.push(`Pre-empt the threat "${o.title}"${o.suggestedLevers.length ? ` (levers: ${o.suggestedLevers.join(", ")})` : ""}.`);
  }
  const weakest = [...crit].sort((a, b) => a.holdsUp - b.holdsUp || a.worldId.localeCompare(b.worldId))[0];
  if (weakest && weakest.holdsUp < 0.5) {
    const w = worlds.find((x) => x.id === weakest.worldId);
    const hint = w?.newOpportunityHints[0];
    out.push(`Stress-test the plan against the critical-risk world "${weakest.title}" (holds up ${weakest.holdsUp.toFixed(2)} of 1)${hint ? `; one way out: ${hint}` : ""}.`);
  }
  const uniq = [...new Set(out)].slice(0, MAX_STRENGTHEN);
  return uniq.length ? uniq : ["No specific weakness found in the simulated worlds; keep monitoring the signals table."];
}

export function analyzePath(tree: GameTree, leafId: string, index: number): PathAnalysis {
  const nodes = pathTo(tree, leafId);
  const leaf = nodes[nodes.length - 1];
  const mechanisms = pathMechanisms(nodes);
  const breaks = findBreaks(nodes, mechanisms);
  const criticalWorlds = criticalWorldResults(nodes);
  const robustness = robustnessOf(criticalWorlds);
  const allWorlds = nodes.flatMap((n) => n.worlds ?? []);
  const first = breaks[0];
  const detail: PathDetail = {
    leafId,
    label: pathLabel(index),
    title: pathTitle(nodes),
    pathPlausibility: leaf.pathPlausibility,
    pathPlausibilityRange: plausibilityRange(leaf),
    plausibilityLabel: PLAUSIBILITY_LABEL,
    series: nodes.map((n) => ({ round: n.round, quarterLabel: n.state.meta.quarterLabel, kpis: { ...n.state.company.kpis } })),
    ...(first ? { brokeAt: { nodeId: first.nodeId, round: first.round, reason: first.reason } } : {}),
    breaks,
    strengthen: strengthening(nodes, mechanisms, breaks, criticalWorlds, allWorlds),
    criticalWorlds,
    ...(robustness !== undefined ? { robustness } : {}),
  };
  return { leafId, label: detail.label, nodes, detail, mechanisms };
}

/** Leaf ids ranked by robustness (best first). Untested paths (no critical-risk world) rank after tested ones. */
export function rankPaths(paths: PathDetail[]): string[] {
  return [...paths]
    .sort((a, b) => {
      const ra = a.robustness ?? -1;
      const rb = b.robustness ?? -1;
      return rb - ra || b.pathPlausibility - a.pathPlausibility || a.leafId.localeCompare(b.leafId);
    })
    .map((p) => p.leafId);
}

function nodeAtOrBefore(nodes: TreeNode[], round: number): TreeNode {
  let best = nodes[0];
  for (const n of nodes) if (n.round <= round) best = n;
  return best;
}

function counterfactual(a: PathAnalysis, b: PathAnalysis): Counterfactual | undefined {
  let idx = -1;
  while (idx + 1 < a.nodes.length && idx + 1 < b.nodes.length && a.nodes[idx + 1].id === b.nodes[idx + 1].id) idx++;
  if (idx < 0 || idx + 1 >= a.nodes.length || idx + 1 >= b.nodes.length) return undefined; // one path is a prefix of the other
  const shared = a.nodes[idx];
  const childA = a.nodes[idx + 1];
  const childB = b.nodes[idx + 1];
  const moveA = childA.moveTaken;
  const moveB = childB.moveTaken;
  const differentDecision = (moveA?.id ?? "") !== (moveB?.id ?? "");
  const horizon = Math.min(a.nodes[a.nodes.length - 1].round, b.nodes[b.nodes.length - 1].round);
  const na = nodeAtOrBefore(a.nodes, horizon);
  const nb = nodeAtOrBefore(b.nodes, horizon);
  const horizonRounds = horizon - shared.round;
  const kpiDeltas = COMPARE_KPIS.map((k) => {
    const va = na.state.company.kpis[k];
    const vb = nb.state.company.kpis[k];
    return { kpi: k, a: va, b: vb, delta: vb - va };
  });
  const statements: string[] = [];
  const at = `${shared.state.meta.quarterLabel} (node ${shared.id})`;
  if (differentDecision) {
    statements.push(`At ${at}, ${a.label} chose "${moveA?.title ?? "no move"}" and ${b.label} chose "${moveB?.title ?? "no move"}".`);
    statements.push("Surprise and macro draws are keyed to this decision node, not to the move, so both branches face the same luck; the differences below come from the decision and its reactions (U6).");
  } else {
    statements.push(`At ${at}, ${a.label} and ${b.label} took the same move ("${moveA?.title ?? "no move"}"); the difference below comes from the world that unfolded, not from the decision.`);
  }
  for (const [label, child] of [[a.label, childA], [b.label, childB]] as const) {
    const sum = child.diffFromParent?.summary.slice(0, 3).join("; ");
    if (sum) statements.push(`${label} first quarter: ${sum}.`);
  }
  const rel = (d: { a: number; b: number; delta: number }) => Math.abs(d.delta) / Math.max(Math.abs(d.a), Math.abs(d.b), 1e-9);
  const ranked = kpiDeltas.filter((d) => d.delta !== 0).sort((x, y) => rel(y) - rel(x)).slice(0, 4);
  for (const d of ranked) {
    statements.push(`After ${horizonRounds} quarter${horizonRounds === 1 ? "" : "s"}, ${d.kpi}: ${a.label} ${fmtNum(d.a)} vs ${b.label} ${fmtNum(d.b)} (${d.delta >= 0 ? "+" : ""}${fmtNum(d.delta)} for ${b.label}).`);
  }
  const la = a.nodes[a.nodes.length - 1];
  const lb = b.nodes[b.nodes.length - 1];
  statements.push(`Path plausibility (uncalibrated): ${a.label} ${pct(la.pathPlausibility)}, ${b.label} ${pct(lb.pathPlausibility)}.`);
  const brokeA = a.detail.breaks[0];
  const brokeB = b.detail.breaks[0];
  statements.push(`Where it broke: ${a.label} ${brokeA ? `${brokeA.quarterLabel} (${brokeA.reason})` : "no break in the simulated worlds"}; ${b.label} ${brokeB ? `${brokeB.quarterLabel} (${brokeB.reason})` : "no break in the simulated worlds"}.`);
  return {
    sharedNodeId: shared.id,
    sharedRound: shared.round,
    leafA: a.leafId,
    leafB: b.leafId,
    differentDecision,
    ...(moveA ? { moveA: moveA.title } : {}),
    ...(moveB ? { moveB: moveB.title } : {}),
    horizonRounds,
    kpiDeltas,
    statements,
  };
}

export interface CompareResult {
  compare: CompareDetail;
  analyses: PathAnalysis[];
}

/** Compare the paths ending in `leafIds`. Throws on unknown or duplicate leaf ids. */
export function buildCompare(tree: GameTree, leafIds: string[], _ctx?: GameContext): CompareResult {
  const ids = [...new Set(leafIds)];
  for (const id of ids) getNode(tree, id);
  const analyses = ids.map((id, i) => analyzePath(tree, id, i));
  const paths = analyses.map((a) => a.detail);
  const counterfactuals: Counterfactual[] = [];
  for (let i = 0; i < analyses.length; i++) {
    for (let j = i + 1; j < analyses.length; j++) {
      const c = counterfactual(analyses[i], analyses[j]);
      if (c) counterfactuals.push(c);
    }
  }
  const whatChanged = counterfactuals.flatMap((c) => {
    const la = analyses.find((a) => a.leafId === c.leafA)?.label ?? c.leafA;
    const lb = analyses.find((a) => a.leafId === c.leafB)?.label ?? c.leafB;
    return c.statements.map((s) => `${la} vs ${lb}: ${s}`);
  });
  return { compare: { paths, ranking: rankPaths(paths), whatChanged, counterfactuals }, analyses };
}
