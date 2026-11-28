// Compare & report (PROMPT §2 Phase 3 as amended by PROMPT_UPDATE_2 §17 and §22):
// compare explored paths (model-calculated KPIs, where each broke) + the strategic learning summary.
// No path probabilities or synthetic percentages are shown (§19.6).
import { useMemo, useState } from "react";
import { api } from "../api/client";
import type { Report as ReportT } from "../../engine/types";
import { buildLearningSummary, qualitativeOnly, type LeadershipBeliefState, type SessionInsight } from "../../engine/learning";
import type { TreeNode } from "../../engine/types";
import { money } from "../lib/format";
import { useGame, useStore } from "../state/store";
import { Button, MicroLabel, Notice, Panel, Skeleton } from "../ui/primitives";
import { LS_INSIGHTS, LS_PROFILE } from "./WarRoom";
import "./warroom.css";

function read<T>(key: string, fallback: T): T {
  try {
    const v = window.localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pathTitle(nodes: Record<string, TreeNode>, leaf: TreeNode): string {
  const steps: string[] = [];
  for (let n: TreeNode | undefined = leaf; n && n.parentId; n = nodes[n.parentId]) if (n.moveTaken) steps.unshift(n.moveTaken.title);
  return steps.join(" → ") || "World State 0";
}

export function Compare() {
  const game = useGame();
  const { dispatch } = useStore();
  const cur = game.context.industry.currency;
  const nodes = game.tree.nodes;
  const leaves = Object.values(nodes).filter((n) => n.childIds.length === 0 && n.parentId !== null);
  const [selected, setSelected] = useState<string[]>(leaves.slice(-4).map((n) => n.id));
  const [report, setReport] = useState<ReportT | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profileId = read<string>(LS_PROFILE, "profile-a").replace(/"/g, "");
  const belief = read<Record<string, LeadershipBeliefState>>("recon.learning.v1", {})[profileId];
  const insights = read<SessionInsight[]>(LS_INSIGHTS, []).filter((i) => i.profileId === profileId);
  const summary = useMemo(
    () => buildLearningSummary({ tree: game.tree, insights, belief, memo: report?.memo, companyName: game.context.company.identity.name }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [report, game.tree],
  );

  async function build() {
    if (!selected.length) return;
    setBusy(true);
    setError(null);
    try {
      setReport(await api.report({ tree: game.tree, pathLeafIds: selected, context: game.contextRef }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));

  return (
    <div className="wr">
      <header className="wr__head">
        <div>
          <MicroLabel>COMPARE · STRATEGIC LEARNING SUMMARY · {profileId.toUpperCase()}</MicroLabel>
          <h1>What you need to know before deciding</h1>
          <p className="muted">ReCon models not only the world, but also leadership's understanding of it.</p>
        </div>
        <div className="wr__row">
          <Button icon="arrow-left" onClick={() => dispatch({ type: "screen/set", screen: "war-room" })}>Back to the war room</Button>
          <Button onClick={() => download("recon-learning-summary.md", summary.markdown, "text/markdown")}>Export Markdown</Button>
          <Button onClick={() => download("recon-session.json", JSON.stringify({ summary, report, tree: game.tree }, null, 1), "application/json")}>Export JSON</Button>
        </div>
      </header>
      {error && <Notice tone="warning" title="Note">{error}</Notice>}

      <Panel title="Conditional plan" className="wr__insights" meta={<span className="mono">DECISION READINESS · NOT A GUARANTEE</span>}>
        <p className="wr__q">{summary.conditionalPlan}</p>
      </Panel>

      <div className="wr__grid">
        <aside className="wr__side">
          <Panel title="Paths to compare" meta={<span className="mono">{leaves.length} LEAVES · MAX 4</span>}>
            {leaves.length === 0 ? (
              <p className="wr__small muted">Explore at least one decision in the war room first.</p>
            ) : (
              <ul className="wr__tree">
                {leaves.map((n) => (
                  <li key={n.id}>
                    <label className="wr__small">
                      <input type="checkbox" checked={selected.includes(n.id)} onChange={() => toggle(n.id)} /> <span className="mono">{n.state.meta.quarterLabel}</span> {pathTitle(nodes, n)}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="primary" onClick={() => void build()} disabled={!selected.length || busy}>Compare selected paths</Button>
          </Panel>
          <Panel title="Assumptions challenged">
            <ul className="wr__list">{summary.challengedAssumptions.length ? summary.challengedAssumptions.map((a) => <li key={a.id + a.byInsight}><strong>{a.id}</strong> "{a.statement}" <span className="muted">— {a.byInsight}</span></li>) : <li className="muted">None yet</li>}</ul>
          </Panel>
          <Panel title="Signals to watch">
            <ul className="wr__list">{summary.signals.map((s) => <li key={s}>{s}</li>)}</ul>
          </Panel>
        </aside>

        <main className="wr__main">
          <Panel title="Most important strategic insights" meta={<span className="mono">{summary.insights.length} FROM THIS SESSION</span>}>
            {summary.insights.length === 0 && <p className="muted">Run at least one decision in the war room to collect insights.</p>}
            {summary.insights.map((i) => (
              <article key={i.title} className="ins">
                <span className="mono ins__cls">{i.classification.toUpperCase()}</span>
                <h3>{i.title}</h3>
                <p className="ins__ctx">{i.whyItMatters}</p>
                <p className="wr__small"><MicroLabel>Next question</MicroLabel> {i.question}</p>
              </article>
            ))}
          </Panel>

          {busy && <Skeleton label="COMPARING PATHS" rows={2} />}
          {report && (
            <Panel title="Compared paths" meta={<span className="mono">MODEL-CALCULATED KPIS</span>}>
              <div className="cmp">
                {report.compare.paths.map((p) => (
                  <div key={p.leafId} className="cmp__col">
                    <MicroLabel>{pathTitle(nodes, nodes[p.leafId])}</MicroLabel>
                    <table className="tbl wr__small">
                      <thead><tr><th>Quarter</th><th>Revenue</th><th>EBIT</th><th>Cash</th></tr></thead>
                      <tbody>
                        {p.series.map((r) => (
                          <tr key={r.round}><td className="mono">{r.quarterLabel}</td><td className="mono">{money(r.kpis.revenueQ ?? 0, cur)}</td><td className="mono">{money(r.kpis.ebitQ ?? 0, cur)}</td><td className="mono">{money(r.kpis.cash ?? 0, cur)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    {p.brokeAt && <p className="wr__small"><MicroLabel>Where it broke</MicroLabel> {p.brokeAt.round}: {qualitativeOnly(p.brokeAt.reason)}</p>}
                    {p.strengthen.length > 0 && <ul className="wr__list">{p.strengthen.map((s) => <li key={s}>{qualitativeOnly(s)}</li>)}</ul>}
                  </div>
                ))}
              </div>
              {report.compare.whatChanged.length > 0 && (
                <>
                  <MicroLabel>What the decision changed (same starting world)</MicroLabel>
                  <ul className="wr__list">{report.compare.whatChanged.map((w) => <li key={w}>{qualitativeOnly(w)}</li>)}</ul>
                </>
              )}
            </Panel>
          )}

          <div className="cmp">
            <Panel title="Previously overlooked"><ul className="wr__list">{summary.overlooked.length ? summary.overlooked.map((x) => <li key={x}>{x}</li>) : <li className="muted">None yet</li>}</ul></Panel>
            <Panel title="Alternatives explored"><ul className="wr__list">{summary.alternativesExplored.length ? summary.alternativesExplored.map((x) => <li key={x}>{x}</li>) : <li className="muted">None yet</li>}</ul></Panel>
            <Panel title="Preventive actions"><ul className="wr__list">{summary.preventiveActions.map((x) => <li key={x}>{x}</li>)}</ul></Panel>
            <Panel title="Contingencies & decision points"><ul className="wr__list">{[...summary.contingencies, ...summary.decisionPoints].map((x) => <li key={x}>{x}</li>)}</ul></Panel>
            <Panel title="Unresolved — investigate next"><ul className="wr__list">{summary.unresolved.map((x) => <li key={x}>{x}</li>)}</ul></Panel>
          </div>
        </main>
      </div>
    </div>
  );
}
