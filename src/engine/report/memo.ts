// Report part 2: the decision memo. (PROMPT §2 Phase 3; U8 conditional strategy + assumption register)
//
// Deterministic. An optional injected `writeMemo` agent may polish the text later (see index.ts);
// this module never calls an LLM. Signals come from `state.tripwires` on the paths' nodes (written by the
// tripwire module); where a mechanism threshold or the cash floor has no tripwire yet, a clearly marked
// derived signal (`id` starts with "derived-") fills the gap so the memo is never empty.
import type { Assumption, Confidence, FutureWorld, GameContext, GameTree, Memo, Mechanism, Tripwire, TreeNode } from "../types";
import type { CompareDetail, CriticalWorldResult } from "../schemas/report";
import { type PathAnalysis, fmtNum, pct } from "./compare";
import { getNode } from "../world/tree";

const STATUS_RANK: Record<Tripwire["status"], number> = { ok: 0, warning: 1, tripped: 2 };
const CONFIDENCE_RANK: Record<Confidence, number> = { verified: 0, estimate: 1, assumption: 2, placeholder: 3 };
export const CASH_FLOOR_ID = "derived-cash-floor";

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    const k = key(it);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function sevFromHoldsUp(h: number, cash?: number): 1 | 2 | 3 {
  if ((cash !== undefined && cash < 0) || h < 0.34) return 3;
  return h < 0.67 ? 2 : 1;
}

function sevFromFrequency(f: number): 1 | 2 | 3 {
  return f >= 0.4 ? 3 : f >= 0.15 ? 2 : 1;
}

function worstConfidence(m: Mechanism): Confidence {
  if (m.evidence.length === 0) return "assumption";
  return m.evidence.reduce<Confidence>((w, e) => (CONFIDENCE_RANK[e.confidence] > CONFIDENCE_RANK[w] ? e.confidence : w), "verified");
}

function allNodes(analyses: PathAnalysis[]): TreeNode[] {
  return uniqueBy(analyses.flatMap((a) => a.nodes), (n) => n.id);
}

function allWorlds(analyses: PathAnalysis[]): { world: FutureWorld; nodeId: string }[] {
  return allNodes(analyses).flatMap((n) => (n.worlds ?? []).map((world) => ({ world, nodeId: n.id })));
}

// ---------------------------------------------------------------------------------------------
// Signals to watch
// ---------------------------------------------------------------------------------------------

export function collectSignals(analyses: PathAnalysis[]): Tripwire[] {
  const byId = new Map<string, Tripwire>();
  for (const a of analyses) {
    for (const node of a.nodes) {
      for (const tw of node.state.tripwires) {
        const prev = byId.get(tw.id);
        // Later definitions win; the worst status seen on any path is kept.
        const status = prev && STATUS_RANK[prev.status] > STATUS_RANK[tw.status] ? prev.status : tw.status;
        byId.set(tw.id, { ...structuredClone(tw), status });
      }
    }
  }
  const out = [...byId.values()];
  const mentions = (needle: string) => out.some((t) => `${t.signal} ${t.threshold}`.toLowerCase().includes(needle.toLowerCase()));

  const mechs = uniqueBy(analyses.flatMap((a) => a.mechanisms), (m) => m.id).filter((m) => m.kind !== "opportunity");
  for (const m of mechs) {
    for (const [i, t] of (m.thresholds ?? []).entries()) {
      if (mentions(t.metric)) continue;
      const op = t.direction === "below" ? "<" : ">";
      const tripped = analyses.some((a) => a.detail.breaks.some((b) => b.kind === "kpi_threshold" && b.kpi === t.metric));
      out.push({
        id: `derived-${m.id}-${i}`,
        signal: `${t.metric} ${t.direction === "below" ? "falls below" : "rises above"} ${fmtNum(t.value)} (${m.title})`,
        source: "Company management accounts and KPI dashboard (derived from a simulated mechanism)",
        threshold: `${t.metric} ${op} ${fmtNum(t.value)}`,
        frequency: "quarterly",
        revisitDecision: `Revisit the plan if "${m.title}" is materialising: ${t.description}`,
        status: tripped ? "tripped" : "ok",
      });
    }
  }
  if (!mentions("cash")) {
    const breached = analyses.some((a) => a.detail.breaks.some((b) => b.kind === "cash_negative"));
    out.push({
      id: CASH_FLOOR_ID,
      signal: "Cash headroom of the entry",
      source: "Treasury and management accounts (derived from the cash KPI)",
      threshold: "cash < 0",
      frequency: "monthly",
      revisitDecision: "Freeze uncommitted capex, stop new openings and re-plan the financing before committing more.",
      status: breached ? "tripped" : "ok",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Plans, contingencies, decision points, risks
// ---------------------------------------------------------------------------------------------

function plans(analyses: PathAnalysis[]): Memo["plans"] {
  return analyses.map((a) => {
    const leaf = a.nodes[a.nodes.length - 1];
    const k = leaf.state.company.kpis;
    const d = a.detail;
    const r = d.pathPlausibilityRange;
    const worst = [...d.criticalWorlds].sort((x, y) => x.holdsUp - y.holdsUp)[0];
    const parts = [
      `Path plausibility (uncalibrated, frequency within simulations): ${pct(r.low)}-${pct(r.high)}.`,
      `At ${leaf.state.meta.quarterLabel}: revenue/q ${fmtNum(k.revenueQ)}, EBIT/q ${fmtNum(k.ebitQ)}, cash ${fmtNum(k.cash)}, ${k.storesOpen} stores open, market share ${k.marketSharePct.toFixed(1)}%.`,
      d.robustness !== undefined && worst
        ? `Robustness ${d.robustness.toFixed(2)} of 1; weakest critical-risk world "${worst.title}" (${worst.holdsUp.toFixed(2)}).`
        : "Robustness: not tested, no critical-risk world was generated on this path.",
      d.brokeAt ? `Breaks first at ${a.nodes.find((n) => n.id === d.brokeAt?.nodeId)?.state.meta.quarterLabel ?? `round ${d.brokeAt.round}`}: ${d.brokeAt.reason}` : "No break in the simulated worlds.",
    ];
    const actions = a.nodes.flatMap((n, i) =>
      n.moveTaken
        ? [`${a.nodes[i - 1].state.meta.quarterLabel}: ${n.moveTaken.title} (${n.moveTaken.actions.map((x) => `${x.lever}.${x.action}`).join(", ") || "no actions"})`]
        : [],
    );
    return { leafId: a.leafId, title: `${d.label}: ${d.title}`, summary: parts.join(" "), actions: actions.length ? actions : ["Keep the current plan."] };
  });
}

function contingencies(analyses: PathAnalysis[], signals: Tripwire[], compare: CompareDetail): Memo["contingencies"] {
  const out: Memo["contingencies"] = signals.map((s) => ({ trigger: `${s.signal} (${s.threshold})`, response: s.revisitDecision }));
  const best = compare.ranking[0];
  const bestLabel = compare.paths.find((p) => p.leafId === best)?.label;
  for (const { world } of uniqueBy(allWorlds(analyses), (x) => x.world.id)) {
    if (!world.isCriticalRisk && world.kind !== "critical_risk") continue;
    const hint = world.newOpportunityHints[0];
    out.push({
      trigger: `If the critical-risk world "${world.title}" emerges`,
      response: hint ?? `Freeze uncommitted capex and fall back to the most robust path${bestLabel ? ` (${bestLabel})` : ""}.`,
      worldId: world.id,
    });
  }
  for (const n of allNodes(analyses)) {
    for (const act of n.moveTaken?.actions ?? []) {
      if (act.timing === "conditional" && act.condition) out.push({ trigger: act.condition, response: `${n.moveTaken?.title}: ${act.lever}.${act.action}` });
    }
  }
  return uniqueBy(out, (c) => c.trigger);
}

function decisionPoints(tree: GameTree, analyses: PathAnalysis[]): Memo["decisionPoints"] {
  const out: Memo["decisionPoints"] = [];
  for (const n of allNodes(analyses)) {
    const moves = uniqueBy(n.childIds.flatMap((id) => (tree.nodes[id]?.moveTaken ? [tree.nodes[id].moveTaken!] : [])), (m) => m.id);
    if (moves.length >= 2) {
      out.push({ nodeId: n.id, round: n.round, question: `Which move at ${n.state.meta.quarterLabel}? ${n.state.meta.strategicQuestion}`, options: moves.map((m) => m.title) });
    }
  }
  for (const a of analyses) {
    const leaf = a.nodes[a.nodes.length - 1];
    const forced = leaf.state.opportunities.filter((o) => o.forcesDecision);
    for (const o of forced) out.push({ nodeId: leaf.id, round: leaf.round, question: `Forced decision at ${leaf.state.meta.quarterLabel}: ${o.title}`, options: o.prefillMove ? [o.prefillMove.title, "Decline"] : ["Act", "Decline"] });
    if (leaf.state.nextActions.length > 0) {
      out.push({ nodeId: leaf.id, round: leaf.round, question: `Next move after ${leaf.state.meta.quarterLabel} on ${a.detail.label}`, options: leaf.state.nextActions.map((m) => m.title) });
    }
  }
  return uniqueBy(out, (d) => `${d.nodeId}|${d.question}`).sort((x, y) => x.round - y.round || x.nodeId.localeCompare(y.nodeId));
}

function risks(analyses: PathAnalysis[]): Memo["risks"] {
  const out: Memo["risks"] = [];
  const worst = new Map<string, CriticalWorldResult>();
  for (const a of analyses) {
    for (const r of a.detail.criticalWorlds) {
      const prev = worst.get(r.worldId);
      if (!prev || r.holdsUp < prev.holdsUp) worst.set(r.worldId, r);
    }
  }
  for (const { world } of uniqueBy(allWorlds(analyses), (x) => x.world.id)) {
    const r = worst.get(world.id);
    if (!r) continue;
    out.push({
      title: `Critical risk: ${world.title}`,
      description: `${world.narrative} Simulation share ${pct(world.simShare)} (${world.plausibility} plausibility, uncalibrated). Holds up ${r.holdsUp.toFixed(2)} of 1 on the weakest path.`,
      severity: sevFromHoldsUp(r.holdsUp, r.cash),
      ...(world.mechanismIds.length ? { mechanismIds: world.mechanismIds } : {}),
      confidence: world.rationale.length ? world.rationale.reduce<Confidence>((w, e) => (CONFIDENCE_RANK[e.confidence] > CONFIDENCE_RANK[w] ? e.confidence : w), "verified") : "assumption",
    });
  }
  for (const m of uniqueBy(analyses.flatMap((a) => a.mechanisms), (x) => x.id)) {
    if (m.kind === "opportunity") continue;
    out.push({
      title: m.title,
      description: `${m.description ? `${m.description} ` : ""}Chain: ${m.chain.join(" → ")}. Seen in ${pct(m.frequency)} of simulated trajectories.`,
      severity: sevFromFrequency(m.frequency),
      mechanismIds: [m.id],
      confidence: worstConfidence(m),
    });
  }
  for (const a of analyses) {
    const cash = a.detail.breaks.find((b) => b.kind === "cash_negative");
    if (cash) {
      out.push({ title: `Liquidity breach on ${a.detail.label}`, description: cash.reason, severity: 3, confidence: "estimate" });
    }
  }
  return uniqueBy(out, (r) => r.title).sort((a, b) => b.severity - a.severity || a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------------------------------------
// Assumption register (U8)
// ---------------------------------------------------------------------------------------------

function assumptionRegister(analyses: PathAnalysis[]): Assumption[] {
  const byId = new Map<string, Assumption>();
  const put = (a: Assumption) => {
    const prev = byId.get(a.id);
    byId.set(a.id, { ...structuredClone(a), brokenIn: [...new Set([...(prev?.brokenIn ?? []), ...(a.brokenIn ?? [])])] });
  };
  const nodes = allNodes(analyses);
  for (const n of nodes) {
    for (const a of n.state.company.assumptions) put(a);
    for (const a of n.moveTaken?.assumptions ?? []) put(a);
    for (const w of n.worlds ?? []) for (const a of w.assumptions ?? []) put(a);
  }
  const broken = new Map<string, Set<string>>();
  const mark = (id: string, where: string) => {
    if (!broken.has(id)) broken.set(id, new Set());
    broken.get(id)!.add(where);
  };
  const lastSeg = (p: string) => p.split(".").pop() ?? p;
  const breaks = analyses.flatMap((a) => a.detail.breaks);
  for (const a of byId.values()) {
    for (const p of a.affects ?? []) {
      for (const b of breaks) {
        if (b.kpi && lastSeg(p) === lastSeg(b.kpi)) mark(a.id, b.nodeId);
      }
    }
  }
  // A critical-risk world exists because one of its listed assumptions fails.
  for (const { world } of allWorlds(analyses)) {
    if (!world.isCriticalRisk && world.kind !== "critical_risk") continue;
    for (const a of world.assumptions ?? []) mark(a.id, world.id);
    // Entry-envelope style assumptions break in worlds that drain cash below zero.
    if (world.kpiPreview.cash !== undefined && world.kpiPreview.cash < 0) {
      for (const a of byId.values()) if ((a.affects ?? []).some((p) => lastSeg(p) === "cash")) mark(a.id, world.id);
    }
  }
  return [...byId.values()].map((a) => ({ ...a, brokenIn: [...new Set([...(a.brokenIn ?? []), ...(broken.get(a.id) ?? [])])] }));
}

// ---------------------------------------------------------------------------------------------
// Conditional strategy (U8)
// ---------------------------------------------------------------------------------------------

function quoteSignal(s: Tripwire): string {
  return `"${s.signal}" (${s.threshold}; source: ${s.source})`;
}

export function conditionalStrategy(compare: CompareDetail, signals: Tripwire[]): string {
  const rank = compare.ranking;
  const A = compare.paths.find((p) => p.leafId === rank[0]);
  if (!A) return "No path was selected, so no conditional strategy can be stated.";
  // B = best-ranked path that is a different strategy from A (same moves in another world is not an alternative).
  const B = rank.slice(1).map((id) => compare.paths.find((p) => p.leafId === id)).find((p) => p && p.title !== A.title);

  const yTw = signals.find((s) => s.id === CASH_FLOOR_ID) ?? signals.find((s) => /cash/i.test(`${s.signal} ${s.threshold}`)) ?? signals[signals.length - 1];
  const cashBreak = A.breaks.find((b) => b.kind === "cash_negative");
  const Y = yTw
    ? `${quoteSignal(yTw)}${cashBreak ? `, which the simulations reach in ${cashBreak.quarterLabel} on ${A.label}` : ""}`
    : `"cash headroom" (cash < 0)`;

  const xTw = signals.find((s) => s !== yTw && s.status !== "tripped" && !s.id.startsWith("derived-")) ?? signals.find((s) => s !== yTw);
  let X: string;
  if (xTw) X = quoteSignal(xTw);
  else {
    const w = [...A.criticalWorlds].sort((x, y) => x.holdsUp - y.holdsUp)[0];
    X = w ? `"${w.title}" (the weakest critical-risk world, ${pct(w.simShare)} of simulations, uncalibrated)` : `"a competitor price response"`;
  }

  const bText = B
    ? `strategy B (${B.title})`
    : "strategy B (a scaled-back variant: pause further openings and hold uncommitted capex until the signal clears)";
  return `Proceed with strategy A (${A.title}). If signal ${X} emerges, switch to ${bText}. If threshold ${Y} is breached, reconsider or suspend the investment.`;
}

export function buildMemo(tree: GameTree, analyses: PathAnalysis[], compare: CompareDetail, _ctx?: GameContext): Memo {
  for (const a of analyses) getNode(tree, a.leafId);
  const signals = collectSignals(analyses);
  return {
    plans: plans(analyses),
    contingencies: contingencies(analyses, signals, compare),
    decisionPoints: decisionPoints(tree, analyses),
    risks: risks(analyses),
    signalsToWatch: signals,
    assumptionRegister: assumptionRegister(analyses),
    conditionalStrategy: conditionalStrategy(compare, signals),
  };
}
