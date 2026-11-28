// War room (PROMPT_UPDATE_2 §17–§21): decision → stakeholder reactions → candidate futures →
// AI Analyst picks ~3 for this leadership team → choose → next question. Qualitative only (§19.6).
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { api, learningApi } from "../api/client";
import type { RoundResult } from "../../engine/types";
import { applyFeedback, type FeedbackKind, type LeadershipBeliefState, type LearningResult, type StrategicInsight } from "../../engine/learning";
import type { LearningProfilesResult } from "../../api/types";
import type { FutureWorld, Kpis, Move, TreeNode } from "../../engine/types";
import { money } from "../lib/format";
import { currentNode, useGame, useStore } from "../state/store";
import { Button, MicroLabel, Notice, Panel, Skeleton } from "../ui/primitives";
import "./warroom.css";

type Round = RoundResult & { candidates?: FutureWorld[]; learning?: LearningResult };
const LS = "recon.learning.v1";
/** Session log of insights shown (read by the Compare & report screen, §22). */
export const LS_INSIGHTS = "recon.insights.v1";
export const LS_PROFILE = "recon.profile.v1";

function logInsights(learning: LearningResult | undefined, nodeId: string) {
  if (!learning) return;
  try {
    const cur = JSON.parse(window.localStorage.getItem(LS_INSIGHTS) ?? "[]") as { id: string; profileId: string }[];
    const add = learning.insights.slice(0, 4).map((i) => ({ ...i, nodeId, profileId: learning.profileId }));
    const merged = [...cur.filter((x) => !add.some((a) => a.id === x.id && a.profileId === x.profileId)), ...add];
    window.localStorage.setItem(LS_INSIGHTS, JSON.stringify(merged.slice(-60)));
  } catch {
    /* storage unavailable */
  }
}

const CLASS_LABEL: Record<StrategicInsight["classification"], string> = {
  already_understood: "ALREADY UNDERSTOOD",
  underexplored: "UNDEREXPLORED",
  potential_blind_spot: "POTENTIAL BLIND SPOT",
  assumption_challenge: "ASSUMPTION CHALLENGE",
  new_opportunity: "NEW OPPORTUNITY",
  uncertain: "UNCERTAIN",
};
const ROLE_LABEL = { reference: "REFERENCE WORLD", risk_or_challenge: "RISK · CHALLENGE", discovery: "DISCOVERY", other: "FUTURE" } as const;
const FEEDBACK: { kind: FeedbackKind; label: string }[] = [
  { kind: "already_considered", label: "Already considered" },
  { kind: "new_insight", label: "New insight" },
  { kind: "challenges_assumption", label: "Challenges our assumption" },
  { kind: "needs_investigation", label: "Needs investigation" },
];
const KPI_ROWS: { key: keyof Kpis; label: string; money?: boolean; fmt?: (v: number) => string }[] = [
  { key: "revenueQ", label: "Revenue / quarter", money: true },
  { key: "ebitQ", label: "EBIT / quarter", money: true },
  { key: "cash", label: "Cash", money: true },
  { key: "storesOpen", label: "Stores open", fmt: (v) => String(Math.round(v)) },
  { key: "marketSharePct", label: "Market share", fmt: (v) => `${v.toFixed(2)} pts` },
  { key: "homeMarketStrain", label: "Home-market strain", fmt: (v) => (v > 1 ? "over capacity" : v > 0.75 ? "stretched" : "within capacity") },
];

function loadBeliefs(): Record<string, LeadershipBeliefState> {
  try {
    return JSON.parse(window.localStorage.getItem(LS) ?? "{}");
  } catch {
    return {};
  }
}

/** Selected worlds in display order with the Analyst's role. */
function worldsFrom(learning: LearningResult | undefined, pool: FutureWorld[], fallback: FutureWorld[]): { world: FutureWorld; role: keyof typeof ROLE_LABEL; why: string }[] {
  if (!learning) return fallback.map((w, i) => ({ world: w, role: i === 0 ? "reference" : "other", why: "" }));
  return learning.selection.flatMap((s) => {
    const w = pool.find((x) => x.id === s.worldId) ?? fallback.find((x) => x.id === s.worldId);
    return w ? [{ world: { ...w, kind: s.role === "reference" ? "baseline" : s.role === "discovery" ? "discovery" : "critical_risk", isCriticalRisk: s.role === "risk_or_challenge" } as FutureWorld, role: s.role, why: s.whyThisMatters }] : [];
  });
}

export function WarRoom() {
  const game = useGame();
  const { dispatch } = useStore();
  const node = currentNode(game);
  const move = game.pendingMove;
  const cur = game.context.industry.currency;
  const ctx = game.contextRef;

  const [profiles, setProfiles] = useState<LearningProfilesResult | null>(null);
  const [profileId, setProfileId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(LS_PROFILE) ?? "profile-a";
    } catch {
      return "profile-a";
    }
  });
  const [beliefs, setBeliefs] = useState<Record<string, LeadershipBeliefState>>(loadBeliefs);
  const [round, setRound] = useState<{ key: string; data: Round } | null>(null);
  const [learning, setLearning] = useState<LearningResult | undefined>();
  const [compare, setCompare] = useState<Record<string, LearningResult> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<Move[]>([]);
  const [text, setText] = useState("");
  const [openWhy, setOpenWhy] = useState<string | null>(null);

  useEffect(() => {
    learningApi.learningProfiles({ context: ctx }).then((p) => {
      setProfiles(p);
      if (p.profiles.length && !p.profiles.some((x) => x.id === profileId)) setProfileId(p.profiles[0].id);
    }).catch((e) => setError(String(e.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS_PROFILE, profileId);
    } catch {
      /* storage unavailable */
    }
  }, [profileId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS, JSON.stringify(beliefs));
    } catch {
      /* storage unavailable */
    }
  }, [beliefs]);

  const profile = profiles?.profiles.find((p) => p.id === profileId);
  const belief: LeadershipBeliefState | undefined = beliefs[profileId] ?? profile?.belief;
  const key = `${node.id}:${move?.id ?? ""}`;
  const data = round?.key === key ? round.data : null;

  useEffect(() => {
    if (move) return;
    setSuggested(node.state.nextActions ?? []);
    if (!node.state.nextActions?.length) api.suggestMoves({ state: node.state, context: ctx }).then((r) => setSuggested(r.moves)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, move?.id]);

  async function run() {
    if (!move) return;
    setBusy("Stakeholder agents react · Director builds candidate futures · AI Analyst selects");
    setError(null);
    setCompare(null);
    try {
      const r = (await api.runRound({ node, move, context: ctx, profileId: profile ? profileId : undefined, belief } as never)) as Round;
      setRound({ key, data: r });
      setLearning(r.learning);
      logInsights(r.learning, node.id);
      if (belief && r.learning) {
        let b = belief;
        for (const i of r.learning.insights.slice(0, 3)) b = applyFeedback(b, i, "shown", node.id);
        setBeliefs((x) => ({ ...x, [profileId]: b }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function switchProfile(id: string) {
    setProfileId(id);
    if (!data?.candidates?.length || !move) return;
    const p = profiles?.profiles.find((x) => x.id === id);
    const res = await learningApi.learningAnalyze({ node, move, candidates: data.candidates, reactionTree: data.reactionTree, context: ctx, profileId: id, belief: beliefs[id] ?? p?.belief });
    setLearning(res);
    logInsights(res, node.id);
  }

  async function runCompare() {
    if (!data?.candidates?.length || !move || !profiles) return;
    setBusy("Re-running only the AI Analyst on the same candidate pool for each profile");
    const out: Record<string, LearningResult> = {};
    for (const p of profiles.profiles) out[p.id] = await learningApi.learningAnalyze({ node, move, candidates: data.candidates, reactionTree: data.reactionTree, context: ctx, profileId: p.id });
    setCompare(out);
    setBusy(null);
  }

  async function choose(worldId: string, shown: FutureWorld[]) {
    if (!move) return;
    setBusy("Applying the chosen world · closing the quarter · Scribe updates memory");
    try {
      const r = await api.chooseWorld({ tree: { ...game.tree, nodes: { ...game.tree.nodes, [node.id]: { ...node, mechanisms: data?.mechanisms } } }, nodeId: node.id, move, worlds: shown, worldId, context: ctx });
      dispatch({ type: "tree/set", tree: r.tree });
      dispatch({ type: "move/pending", move: null });
      setSuggested(r.suggestedMoves);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function parseAndSet(t: string) {
    setBusy("Strategy Analyst interprets the decision");
    try {
      const r = await api.parseMove({ state: node.state, text: t, context: ctx });
      dispatch({ type: "move/pending", move: { ...r.move, id: `${r.move.id}-${node.id}`, title: r.move.title || t } });
      if (r.requiredAssumptions.length || r.warnings.length) setError(`I understood this as: ${r.interpretation}${r.requiredAssumptions.length ? ` Assumptions needed: ${r.requiredAssumptions.map((a) => a.text).join("; ")}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function feedback(i: StrategicInsight, kind: FeedbackKind) {
    if (!belief) return;
    setBeliefs((x) => ({ ...x, [profileId]: applyFeedback(belief, i, kind, node.id) }));
  }

  const shown = useMemo(() => worldsFrom(learning, data?.candidates ?? [], data?.worlds ?? []), [learning, data]);
  const feedbackOf = (id: string) => belief?.exploredInsights.find((x) => x.insightId === id)?.feedback;

  return (
    <div className="wr">
      <header className="wr__head">
        <div>
          <MicroLabel>{node.state.meta.quarterLabel} · NODE {node.id.toUpperCase()} · ROUND {node.round}</MicroLabel>
          <h1>{move ? move.title : "Decide the next move"}</h1>
          <p className="muted">Don't simulate more futures. Explore the futures that teach you the most.</p>
        </div>
        {profiles && profiles.profiles.length > 0 && (
          <div className="wr__profiles" role="group" aria-label="Leadership profile">
            {profiles.profiles.map((p) => (
              <button key={p.id} className={`wr__chip ${p.id === profileId ? "is-on" : ""}`} onClick={() => void switchProfile(p.id)}>
                {p.name.split(" — ")[0]}
              </button>
            ))}
          </div>
        )}
      </header>

      {error && <Notice tone="warning" title="Note">{error}</Notice>}
      {busy && <Skeleton label={busy.toUpperCase()} rows={2} />}

      <div className="wr__grid">
        <aside className="wr__side">
          <Panel title="World state" meta={<span className="mono">MODEL-CALCULATED</span>}>
            <dl className="wr__kpis">
              {KPI_ROWS.map((r) => (
                <div key={r.key}>
                  <dt>{r.label}</dt>
                  <dd className="mono">{r.money ? money(node.state.company.kpis[r.key], cur) : r.fmt!(node.state.company.kpis[r.key])}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          {profile && belief && (
            <Panel title="Leadership context" meta={<span className="mono tag-syn">SYNTHETIC DEMO DATA</span>}>
              <p className="wr__small muted">{profile.description}</p>
              <MicroLabel>Current assumptions</MicroLabel>
              <ul className="wr__list">
                {belief.assumptions.map((a) => (
                  <li key={a.id}>
                    {a.statement} <span className="mono muted">{a.id} · {a.status.toUpperCase()} · {a.sourceIds.join(", ")}</span>
                  </li>
                ))}
              </ul>
              <MicroLabel>Known risks</MicroLabel>
              <ul className="wr__list">{belief.knownRisks.map((r) => <li key={r.text}>{r.text}</li>)}</ul>
              <MicroLabel>Unresolved questions</MicroLabel>
              <ul className="wr__list">{belief.openQuestions.map((q) => <li key={q.text}>{q.text}</li>)}</ul>
              <MicroLabel>Prior decisions</MicroLabel>
              <ul className="wr__list">{belief.priorDecisions.map((d) => <li key={d.id}>{d.title}</li>)}</ul>
              {belief.exploredInsights.length > 0 && (
                <>
                  <MicroLabel>Learned this session</MicroLabel>
                  <ul className="wr__list">{belief.exploredInsights.map((x) => <li key={x.insightId}>{x.title} <span className="mono muted">{x.feedback ? x.feedback.replace(/_/g, " ").toUpperCase() : `SHOWN ×${x.timesShown}`}</span></li>)}</ul>
                </>
              )}
            </Panel>
          )}
          <Button variant="primary" iconRight="arrow-right" onClick={() => dispatch({ type: "screen/set", screen: "compare" })}>Compare &amp; learning summary</Button>
          <TreeNav nodes={Object.values(game.tree.nodes)} currentId={node.id} onGo={(id) => { dispatch({ type: "tree/goto", nodeId: id }); dispatch({ type: "move/pending", move: null }); }} />
        </aside>

        <main className="wr__main">
          {!move && (
            <Panel title="Decision board" meta={<span className="mono">LEADERSHIP CONTROLS ITS OWN ACTIONS</span>}>
              {learning?.nextQuestion && (
                <div className="wr__nextq">
                  <MicroLabel>Next strategic question</MicroLabel>
                  <p className="wr__q">{learning.nextQuestion.question}</p>
                  <p className="wr__small muted">{learning.nextQuestion.why}</p>
                  <div className="wr__moves">
                    {learning.nextQuestion.experiments.map((x) => (
                      <button key={x.title} className="wr__move" onClick={() => void parseAndSet(x.moveText)}>
                        <strong>{x.title}</strong>
                        <span className="muted">{x.moveText}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <MicroLabel>Suggested moves</MicroLabel>
              <div className="wr__moves">
                {suggested.map((m) => (
                  <button key={m.id} className="wr__move" onClick={() => dispatch({ type: "move/pending", move: { ...m, id: `${m.id}-${node.id}` } })}>
                    <strong>{m.title}</strong>
                    <span className="mono muted">{m.posture.toUpperCase()}</span>
                  </button>
                ))}
              </div>
              <MicroLabel>Your own decision</MicroLabel>
              <textarea className="wr__text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Delay the opening of three stores by six months, redirect the released capital to digital marketing and e-commerce, and protect the budget allocated to the home-market expansion." />
              <Button variant="primary" onClick={() => text.trim() && void parseAndSet(text.trim())} disabled={!text.trim()}>Interpret decision</Button>
            </Panel>
          )}

          {move && !data && !busy && (
            <Panel title="Ready to explore" meta={<span className="mono">{move.actions.length} LEVER ACTIONS</span>}>
              <p>{move.rationale}</p>
              <div className="wr__row">
                <Button variant="primary" icon="arrow-right" onClick={() => void run()}>Explore this decision</Button>
                <Button variant="ghost" onClick={() => dispatch({ type: "move/pending", move: null })}>Choose another decision</Button>
              </div>
            </Panel>
          )}

          {data && learning && (
            <>
              <Panel title="Strategic insights" className="wr__insights" meta={<span className="mono">AI ANALYST · {learning.insights.length} FINDINGS</span>}>
                {learning.insights.slice(0, 4).map((i) => (
                  <article key={i.id} className={`ins ins--${i.classification}`}>
                    <div className="ins__top">
                      <span className="mono ins__cls">{CLASS_LABEL[i.classification]}</span>
                      <span className="mono muted">IMPACT {i.strategicImpact.toUpperCase()} · PLAUSIBILITY {i.plausibility.toUpperCase()}</span>
                    </div>
                    <h3>{i.title}</h3>
                    <p>{i.description}</p>
                    <p className="ins__ctx">{i.leadershipContext}</p>
                    <ol className="ins__chain">{i.causalChain.map((c, k) => <li key={k}>{c}</li>)}</ol>
                    <p><MicroLabel>Research question</MicroLabel> {i.suggestedResearchQuestion}</p>
                    <p className="wr__small muted"><MicroLabel>Signals</MicroLabel> {i.signalsToWatch.join(" · ")} — <em>{i.uncertainty}</em></p>
                    <div className="ins__fb">
                      {FEEDBACK.map((f) => (
                        <button key={f.kind} className={`wr__chip ${feedbackOf(i.id) === f.kind ? "is-on" : ""}`} onClick={() => feedback(i, f.kind)}>{f.label}</button>
                      ))}
                    </div>
                  </article>
                ))}
              </Panel>

              <div className="wr__worlds">
                {shown.map(({ world: w, role, why }) => (
                  <WorldCard key={w.id} w={w} role={role} why={why} base={node.state.company.kpis} cur={cur} open={openWhy === w.id} onToggle={() => setOpenWhy(openWhy === w.id ? null : w.id)} onChoose={() => void choose(w.id, shown.map((x) => x.world))} />
                ))}
              </div>

              <Panel title="Same company, same world, same decision — different learning needs" meta={<span className="mono">CONTROLLED COMPARISON</span>}>
                <p className="wr__small muted">{learning.comparison}</p>
                {!compare ? (
                  <Button onClick={() => void runCompare()}>Compare leadership profiles on the same candidate pool</Button>
                ) : (
                  <CompareTable compare={compare} profiles={profiles!} pool={data.candidates ?? []} />
                )}
              </Panel>

              <Panel title="Exploration brief (before simulation)" meta={<span className="mono">GUIDANCE, NOT OUTCOMES</span>}>
                <ul className="wr__list">
                  {learning.brief.priorityQuestions.map((q) => <li key={q}>{q}</li>)}
                  {learning.brief.potentialBlindSpots.map((q) => <li key={q} className="muted">{q}</li>)}
                </ul>
                <p className="wr__small muted">At least one candidate future is always generated without these hypotheses (open exploration).</p>
              </Panel>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function WorldCard({ w, role, why, base, cur, open, onToggle, onChoose }: { w: FutureWorld; role: keyof typeof ROLE_LABEL; why: string; base: Kpis; cur: string; open: boolean; onToggle: () => void; onChoose: () => void }) {
  const d = (k: keyof Kpis) => (w.kpiPreview[k] ?? base[k]) - base[k];
  return (
    <article className={`wcard wcard--${role}`}>
      <div className="wcard__top">
        <span className="mono">{ROLE_LABEL[role]}</span>
        <span className="mono muted">PLAUSIBILITY {w.plausibility.toUpperCase()}</span>
      </div>
      <h3>{w.title}</h3>
      <p className="wr__small">{w.narrative}</p>
      {why && (
        <div className="wcard__why">
          <MicroLabel>Why this matters to your leadership team</MicroLabel>
          <p>{why}</p>
        </div>
      )}
      <MicroLabel>Stakeholder reactions <span className="muted">· AGENT-PROPOSED</span></MicroLabel>
      <ul className="wr__list">{w.reactions.filter((r) => r.action !== "ignore").slice(0, 4).map((r) => <li key={r.optionId}>{r.title.includes(":") ? r.title : `${r.actorName}: ${r.title}`}</li>)}</ul>
      <MicroLabel>Business consequences this quarter <span className="muted">· MODEL-CALCULATED</span></MicroLabel>
      <dl className="wr__kpis wr__kpis--sm">
        <div><dt>Revenue</dt><dd className="mono">{signed(d("revenueQ"), cur)}</dd></div>
        <div><dt>EBIT</dt><dd className="mono">{signed(d("ebitQ"), cur)}</dd></div>
        <div><dt>Cash</dt><dd className="mono">{signed(d("cash"), cur)}</dd></div>
      </dl>
      {w.assumptions && w.assumptions.length > 0 && (
        <>
          <MicroLabel>Key assumptions</MicroLabel>
          <ul className="wr__list">{w.assumptions.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
        </>
      )}
      <button className="wcard__toggle mono" onClick={onToggle}>{open ? "HIDE" : "WHY?"} CAUSAL CHAIN</button>
      {open && (
        <ol className="ins__chain">
          {w.causalTimeline.map((s) => (
            <li key={s.id}>
              <span className="mono muted">{s.actorId === "player" ? "DECISION" : s.actorId === "surprise" ? "SURPRISE" : "AGENT"}</span> {s.action}
              {s.changed.length > 0 && <span className="muted"> → {s.changed.join("; ")}</span>}
            </li>
          ))}
        </ol>
      )}
      <Button variant="primary" size="sm" onClick={onChoose}>Explore from this world</Button>
    </article>
  );
}

function signed(v: number, cur: string) {
  return `${v >= 0 ? "+" : "−"}${money(Math.abs(v), cur)}`;
}

function CompareTable({ compare, profiles, pool }: { compare: Record<string, LearningResult>; profiles: LearningProfilesResult; pool: FutureWorld[] }) {
  const title = (id: string) => pool.find((w) => w.id === id)?.title ?? id;
  const first = compare[profiles.profiles[0].id];
  return (
    <div className="cmp">
      <div className="cmp__col">
        <MicroLabel>Generic baseline (plausibility + impact + diversity)</MicroLabel>
        <ol>{first.baseline.map((b) => <li key={b.worldId}>{title(b.worldId)}</li>)}</ol>
      </div>
      {profiles.profiles.map((p) => (
        <div key={p.id} className="cmp__col">
          <MicroLabel>{p.name}</MicroLabel>
          <ol>
            {compare[p.id].selection.map((s) => (
              <li key={s.worldId}>
                <strong>{title(s.worldId)}</strong>
                <span className="wr__small muted"> {s.whyThisMatters}</span>
              </li>
            ))}
          </ol>
          <p className="wr__small"><MicroLabel>Top insight</MicroLabel> {compare[p.id].insights[0]?.title} ({CLASS_LABEL[compare[p.id].insights[0]?.classification ?? "uncertain"]})</p>
        </div>
      ))}
    </div>
  );
}

function TreeNav({ nodes, currentId, onGo }: { nodes: TreeNode[]; currentId: string; onGo: (id: string) => void }) {
  const byParent = new Map<string | null, TreeNode[]>();
  for (const n of nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const render = (parent: string | null, depth: number): ReactElement[] =>
    (byParent.get(parent) ?? []).flatMap((n) => [
      <li key={n.id} style={{ paddingLeft: depth * 12 }}>
        <button className={`wr__node ${n.id === currentId ? "is-on" : ""}`} onClick={() => onGo(n.id)}>
          <span className="mono">{n.state.meta.quarterLabel}</span> {n.kind === "root" ? "World State 0" : n.label ?? n.moveTaken?.title}
          {n.moveTaken && <span className="mono muted"> · {n.moveTaken.title}</span>}
        </button>
      </li>,
      ...render(n.id, depth + 1),
    ]);
  return (
    <Panel title="Strategy tree" meta={<span className="mono">{nodes.length} NODES · BRANCHES IMMUTABLE</span>}>
      <ul className="wr__tree">{render(null, 0)}</ul>
    </Panel>
  );
}
