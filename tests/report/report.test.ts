import { describe, expect, it } from "vitest";
import { ReportSchema } from "../../src/engine/schemas";
import { ReportDetailSchema as DetailFromFile } from "../../src/engine/schemas/report";
import { MEMO_SECTIONS, buildReport, buildReportWithAgents } from "../../src/engine/report";
import type { GameTree } from "../../src/engine/types";
import { bundle } from "../../data/bundle";
import { createFileProviders, resolveContext } from "../../src/engine/data";
import { buildFixture } from "./fixture";

const fx = buildFixture();
const report = buildReport(fx.tree, [fx.A, fx.B, fx.C, fx.D], fx.ctx);

function keysDeep(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((v) => keysDeep(v, out));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) (out.push(k), keysDeep(v, out));
  return out;
}

describe("buildReport on a hand-built Thansen tree", () => {
  it("returns the API Report shape (and the richer detail shape)", () => {
    expect(ReportSchema.safeParse(report).success).toBe(true);
    expect(DetailFromFile.safeParse(report).success).toBe(true);
    expect(Object.keys(report).sort()).toEqual(["compare", "markdown", "memo", "notes"]);
    expect(Object.keys(report.memo).sort()).toEqual(["assumptionRegister", "conditionalStrategy", "contingencies", "decisionPoints", "plans", "risks", "signalsToWatch"]);
  });

  it("does not mutate the tree and is deterministic", () => {
    const snap = structuredClone(fx.tree);
    const again = buildReport(fx.tree, [fx.A, fx.B, fx.C, fx.D], fx.ctx);
    expect(fx.tree).toEqual(snap);
    expect(again).toEqual(report);
  });

  it("compare: KPI trajectory per path per round, with plausibility", () => {
    const pa = report.compare.paths.find((p) => p.leafId === fx.A)!;
    expect(pa.label).toBe("Path A");
    expect(pa.series.map((s) => s.round)).toEqual([0, 1, 2]);
    expect(pa.series.map((s) => s.quarterLabel)).toEqual(["Q1 2027", "Q2 2027", "Q3 2027"]);
    expect(pa.series[2].kpis.revenueQ).toBe(2_600_000);
    expect(pa.pathPlausibility).toBe(fx.tree.nodes[fx.A].pathPlausibility);
    expect(pa.pathPlausibilityRange.low).toBeLessThanOrEqual(pa.pathPlausibility);
    expect(pa.pathPlausibilityRange.high).toBeGreaterThanOrEqual(pa.pathPlausibilityRange.low);
    expect(pa.plausibilityLabel).toContain("UNCALIBRATED");
  });

  it("compare: marks where each path broke (cash < 0, tripwire tripped, threshold, strain)", () => {
    const pa = report.compare.paths.find((p) => p.leafId === fx.A)!;
    const pb = report.compare.paths.find((p) => p.leafId === fx.B)!;
    expect(pa.brokeAt).toBeUndefined();
    expect(pa.breaks).toEqual([]);
    expect(pb.brokeAt).toMatchObject({ nodeId: "n4", round: 2 });
    const kinds = pb.breaks.map((b) => b.kind);
    expect(kinds).toEqual(expect.arrayContaining(["cash_negative", "tripwire_tripped", "kpi_threshold", "home_market_strain"]));
    expect(pb.breaks[0].kind).toBe("cash_negative");
    expect(pb.breaks.find((b) => b.kind === "kpi_threshold")?.reason).toContain("grossMarginPct");
  });

  it("compare: strengthening suggestions come from mechanisms, breaks and opportunities", () => {
    const pb = report.compare.paths.find((p) => p.leafId === fx.B)!;
    expect(pb.strengthen.length).toBeGreaterThan(0);
    expect(pb.strengthen.join(" ")).toContain("Single distributor leverage");
    expect(pb.strengthen.join(" ")).toMatch(/financing backstop/);
    const pa = report.compare.paths.find((p) => p.leafId === fx.A)!;
    expect(pa.strengthen.join(" ")).toContain("Spring tyre season demand");
    expect(pa.strengthen.join(" ")).toContain("Incumbent price war");
  });

  it("robustness is computed from critical-risk worlds only (worst-weighted), and ranks the survivor first", () => {
    for (const p of report.compare.paths) {
      expect(p.criticalWorlds.length).toBeGreaterThan(0);
      const ids = p.criticalWorlds.map((w) => w.worldId);
      for (const id of ids) expect(["w-price-war", "w-squeeze", "w-rent"]).toContain(id);
      const scores = p.criticalWorlds.map((w) => w.holdsUp);
      const expected = 0.6 * Math.min(...scores) + 0.4 * (scores.reduce((s, x) => s + x, 0) / scores.length);
      expect(p.robustness).toBeCloseTo(expected, 2);
    }
    const rank = report.compare.ranking;
    expect(rank).toHaveLength(4);
    expect(rank.indexOf(fx.A)).toBeLessThan(rank.indexOf(fx.B));
    expect(rank[rank.length - 1]).toBe(fx.B);
  });

  it("robustness reacts to critical-risk worlds, not to non-critical ones", () => {
    const edit = (nodeId: string, worldId: string, patch: Record<string, number>): GameTree => {
      const t = structuredClone(fx.tree);
      const w = t.nodes[nodeId].worlds!.find((x) => x.id === worldId)!;
      Object.assign(w.kpiPreview, patch);
      return t;
    };
    const robustOf = (t: GameTree, leaf: string) => buildReport(t, [leaf], fx.ctx).compare.paths[0].robustness!;
    const base = robustOf(fx.tree, fx.A);
    // Make a baseline world catastrophic: robustness unchanged.
    expect(robustOf(edit("n3", "w-click-ok", { cash: -9_000_000 }), fx.A)).toBe(base);
    // Make the critical world catastrophic: robustness drops.
    expect(robustOf(edit("n3", "w-rent", { cash: -9_000_000 }), fx.A)).toBeLessThan(base);
  });

  it("a path with a better average but a catastrophic critical world ranks below a steadier one", () => {
    const t = structuredClone(fx.tree);
    // Path A gets rich baseline outcomes but its critical world burns the cash.
    t.nodes.n3.state.company.kpis.revenueQ = 20_000_000;
    t.nodes.n3.worlds!.find((w) => w.id === "w-rent")!.kpiPreview = { cash: -8_000_000, ebitQ: -5_000_000 };
    const r = buildReport(t, [fx.A, fx.C], fx.ctx);
    expect(r.compare.ranking[0]).toBe(fx.C);
  });

  it("what this decision changed: different decisions vs the same move in a different world", () => {
    const wc = report.compare.whatChanged.join("\n");
    expect(wc).toMatch(/Path A vs Path C: At Q2 2027 \(node n1\), Path A chose "Add click and collect" and Path C chose "Pause openings and hold prices"/);
    expect(wc).toMatch(/keyed to this decision node/);
    expect(wc).toMatch(/Path A vs Path D: .*took the same move/);
    const same = report.compare.counterfactuals.find((c) => c.leafA === fx.A && c.leafB === fx.D)!;
    expect(same.differentDecision).toBe(false);
    const diff = report.compare.counterfactuals.find((c) => c.leafA === fx.A && c.leafB === fx.C)!;
    expect(diff.differentDecision).toBe(true);
    expect(diff.sharedNodeId).toBe("n1");
    // Paths A and B share only the root: first decision differs.
    const ab = report.compare.counterfactuals.find((c) => c.leafA === fx.A && c.leafB === fx.B)!;
    expect(ab.sharedNodeId).toBe("n0");
    expect(ab.kpiDeltas.find((d) => d.kpi === "cash")?.delta).toBe(-1_200_000 - 8_800_000);
  });

  it("memo: every section has real content", () => {
    const m = report.memo;
    expect(m.plans).toHaveLength(4);
    expect(m.plans[0].actions[0]).toMatch(/^Q1 2027: Open 4 stores/);
    expect(m.contingencies.some((c) => c.worldId === "w-squeeze")).toBe(true);
    expect(m.contingencies.some((c) => c.trigger === "competitor price index < 0.92")).toBe(true);
    expect(m.decisionPoints.some((d) => d.nodeId === "n0" && d.options.length === 2)).toBe(true);
    expect(m.decisionPoints.some((d) => d.nodeId === "n1" && d.options.includes("Pause openings and hold prices"))).toBe(true);
    expect(m.risks.length).toBeGreaterThan(2);
    expect(m.risks[0].severity).toBe(3);
    expect(m.risks.some((r) => r.title === "Critical risk: Price war")).toBe(true);
  });

  it("memo: signals table has the tripwire columns and the worst status", () => {
    const s = report.memo.signalsToWatch;
    const price = s.find((x) => x.id === "tw-price")!;
    expect(price).toMatchObject({ signal: "Leader price index", source: "Competitor price monitoring", threshold: "leader price index < 0.92", frequency: "monthly" });
    expect(price.revisitDecision).toBeTruthy();
    expect(price.status).toBe("tripped");
    expect(s.some((x) => x.id === "derived-cash-floor")).toBe(true);
    // A mechanism threshold no tripwire covers becomes a clearly marked derived signal.
    const derived = s.find((x) => x.id === "derived-m-price-war-0")!;
    expect(derived.threshold).toBe("grossMarginPct < 30");
    expect(derived.status).toBe("tripped");
    expect(report.markdown).toContain("(derived)");
  });

  it("memo: assumption register has owner, value and the simulations that broke each assumption", () => {
    const reg = report.memo.assumptionRegister;
    const budget = reg.find((a) => a.id === "as-entryBudget")!;
    expect(budget.owner).toBe("player");
    expect(budget.value).toBe(12_000_000);
    expect(budget.brokenIn).toEqual(expect.arrayContaining(["n4", "w-squeeze"]));
    const sc = reg.find((a) => a.id === "as-supplyChain")!;
    expect(sc.brokenIn).toContain("w-price-war");
    expect(reg.find((a) => a.id === "as-click")?.owner).toBe("coo");
    expect(reg.find((a) => a.id === "as-brand")?.brokenIn).toEqual([]);
  });

  it("memo: conditional strategy has the U8 form and names the most robust path as A", () => {
    const cs = report.memo.conditionalStrategy;
    expect(cs).toMatch(/^Proceed with strategy A \(.+\)\. If signal .+ emerges, switch to strategy B \(.+\)\. If threshold .+ is breached, reconsider or suspend the investment\.$/s);
    const best = report.compare.paths.find((p) => p.leafId === report.compare.ranking[0])!;
    const second = report.compare.ranking.slice(1).map((id) => report.compare.paths.find((p) => p.leafId === id)!).find((p) => p.title !== best.title)!;
    expect(cs).toContain(`strategy A (${best.title})`);
    expect(cs).toContain(`strategy B (${second.title})`);
    expect(cs).toContain("cash < 0");
  });

  it("single path still yields a well-formed conditional strategy", () => {
    const r = buildReport(fx.tree, [fx.A], fx.ctx);
    expect(r.memo.conditionalStrategy).toMatch(/^Proceed with strategy A \(.+\)\. If signal .+ emerges, switch to strategy B \(.+\)\. If threshold .+ is breached, reconsider or suspend the investment\.$/s);
    expect(r.compare.whatChanged).toEqual([]);
  });

  it("honesty: no 'probability' in any key or in the Markdown", () => {
    expect(keysDeep(report).filter((k) => /probab/i.test(k))).toEqual([]);
    expect(report.markdown.toLowerCase()).not.toContain("probab");
    expect(JSON.stringify(report).toLowerCase()).not.toContain("probab");
    expect(report.markdown).toContain("UNCALIBRATED");
  });

  it("markdown contains every memo section and the signal table columns", () => {
    for (const h of MEMO_SECTIONS) expect(report.markdown).toContain(`## ${h}`);
    for (const h of ["Plans", "Contingencies", "Decision points", "Risks", "Signals to watch", "Assumption register", "Conditional strategy"]) expect(report.markdown).toContain(`## ${h}`);
    expect(report.markdown).toContain("| Signal | Source | Threshold | Frequency | Revisit decision | Status |");
    expect(report.markdown).toContain(report.memo.conditionalStrategy);
    expect(report.markdown).toContain("Strategic question: How should Thansen expand into the Finnish market?");
  });

  it("rejects unknown leaves and empty lists", () => {
    expect(() => buildReport(fx.tree, ["nope"], fx.ctx)).toThrow(/Unknown tree node/);
    expect(() => buildReport(fx.tree, [], fx.ctx)).toThrow();
  });

  it("agents.writeMemo can polish the text; invalid or throwing agents fall back", async () => {
    const polished = await buildReportWithAgents(fx.tree, [fx.A, fx.B], fx.ctx, {
      agents: { writeMemo: (m) => ({ ...m, conditionalStrategy: `${m.conditionalStrategy} (polished)` }) },
    });
    expect(polished.memo.conditionalStrategy.endsWith("(polished)")).toBe(true);
    expect(polished.markdown).toContain("(polished)");
    const base = buildReport(fx.tree, [fx.A, fx.B], fx.ctx);
    const failed = await buildReportWithAgents(fx.tree, [fx.A, fx.B], fx.ctx, { agents: { writeMemo: () => { throw new Error("boom"); } } });
    expect(failed).toEqual(base);
    const bad = await buildReportWithAgents(fx.tree, [fx.A, fx.B], fx.ctx, { agents: { writeMemo: (m) => ({ ...m, conditionalStrategy: "  " }) } });
    expect(bad).toEqual(base);
  });

  it("works for a second company with no code changes (generality)", () => {
    const ctx2 = resolveContext({ companyId: "generic-nordic-b2b", countryCode: "FI", industryId: "industrial-supplies" }, createFileProviders(bundle));
    const f2 = buildFixture(ctx2);
    const r2 = buildReport(f2.tree, [f2.A, f2.B], f2.ctx);
    expect(DetailFromFile.safeParse(r2).success).toBe(true);
    expect(r2.markdown).toContain("Nordvik Industrial Supply");
    expect(r2.memo.conditionalStrategy).toMatch(/^Proceed with strategy A/);
  });
});
