// PROMPT_UPDATE_3: one continuous exploration view.
// Left: the strategy tree (World State nodes ↔ Decision nodes ↔ futures). Right: whatever is selected —
// a World State (overview / what happened / what changed / what to learn / what next), a Decision
// (primary insight + ~3 futures), or a not-yet-entered future. Details stay behind <details>.
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { api, learningApi } from "../api/client";
import type { LearningProfilesResult } from "../../api/types";
import { applyFeedback, type FeedbackKind, type LeadershipBeliefState, type LearningResult, type StrategicInsight } from "../../engine/learning";
import type { FutureWorld, Kpis, Move, ReactionTree, RoundResult, TreeNode } from "../../engine/types";
import { money } from "../lib/format";
import { currentNode, useGame, useStore } from "../state/store";
import { Button, Notice } from "../ui/primitives";
import { LS_INSIGHTS, LS_PROFILE } from "./WarRoom";
import "./explore.css";

type Round = RoundResult & { candidates?: FutureWorld[]; learning?: LearningResult };
interface CacheEntry {
  nodeId: string;
  move: Move;
  candidates: FutureWorld[];
  reactionTree: ReactionTree;
  mechanisms: Round["mechanisms"];
  learningBy: Record<string, LearningResult>;
}
type Focus = { kind: "world"; nodeId: string } | { kind: "decision"; key: string } | { kind: "future"; key: string; worldId: string };

const LS_ROUNDS = "recon.rounds.v1";
const LS_BELIEFS = "recon.learning.v1";
const ckey = (nodeId: string, moveId: string) => `${nodeId}::${moveId}`;

function load<T>(k: string, d: T): T {
  try {
    const v = window.localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
}
function save(k: string, v: unknown) {
  try {
    window.localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or unavailable: the session still works */
  }
}

const PROGRESS = ["Stakeholders are responding", "Alternative futures are being constructed", "The Analyst is identifying the most useful futures for your team"];
const KPI: { key: keyof Kpis; label: string; fmt: "money" | "int" | "pts" }[] = [
  { key: "revenueQ", label: "Revenue per quarter", fmt: "money" },
  { key: "ebitQ", label: "EBIT per quarter", fmt: "money" },
  { key: "cash", label: "Cash", fmt: "money" },
  { key: "storesOpen", label: "Stores open", fmt: "int" },
  { key: "marketSharePct", label: "Market share", fmt: "pts" },
];

export function Explore() {
  const game = useGame();
  const { dispatch } = useStore();
  const ctx = game.contextRef;
  const cur = game.context.industry.currency;
  const nodes = game.tree.nodes;

  const [org, setOrg] = useState<LearningProfilesResult | null>(null);
  const [profileId, setProfileId] = useState<string>(() => load<string>(LS_PROFILE, "profile-a").replace(/"/g, ""));
  const [prevProfile, setPrevProfile] = useState<string | null>(null);
  const [beliefs, setBeliefs] = useState<Record<string, LeadershipBeliefState>>(() => load(LS_BELIEFS, {}));
  const [cache, setCache] = useState<Record<string, CacheEntry>>(() => load(LS_ROUNDS, {}));
  const [focus, setFocus] = useState<Focus>({ kind: "world", nodeId: game.tree.currentId });
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [suggest, setSuggest] = useState<Move[]>([]);
  const autoRan = useRef<string | null>(null);

  useEffect(() => {
    learningApi.learningProfiles({ context: ctx }).then(setOrg).catch(() => setOrg(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => save(LS_ROUNDS, cache), [cache]);
  useEffect(() => save(LS_BELIEFS, beliefs), [beliefs]);
  useEffect(() => {
    try {
      window.localStorage.setItem(LS_PROFILE, profileId);
    } catch {
      /* ignore */
    }
  }, [profileId]);

  const profile = org?.profiles.find((p) => p.id === profileId);
  const belief = beliefs[profileId] ?? profile?.belief;

  // A move committed from the structured builder (entry screen) runs straight away (§9).
  useEffect(() => {
    const m = game.pendingMove;
    if (!m || !org) return;
    const node = currentNode(game);
    if (autoRan.current === m.id || cache[ckey(node.id, m.id)]) return;
    autoRan.current = m.id;
    void run(node, m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.pendingMove?.id, org]);

  async function run(node: TreeNode, move: Move) {
    setError(null);
    setStep(0);
    const timers = [setTimeout(() => setStep(1), 700), setTimeout(() => setStep(2), 1400)];
    try {
      const r = (await api.runRound({ node, move, context: ctx, profileId: profile ? profileId : undefined, belief } as never)) as Round;
      const key = ckey(node.id, move.id);
      const learningBy: Record<string, LearningResult> = r.learning ? { [profileId]: r.learning } : {};
      setCache((c) => ({ ...c, [key]: { nodeId: node.id, move, candidates: r.candidates ?? r.worlds, reactionTree: r.reactionTree, mechanisms: r.mechanisms, learningBy } }));
      if (r.learning) logInsights(r.learning, node.id);
      dispatch({ type: "move/pending", move: null });
      setPrevProfile(null);
      setFocus({ kind: "decision", key });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      timers.forEach(clearTimeout);
      setStep(null);
    }
  }

  async function learningFor(entry: CacheEntry, pid: string): Promise<LearningResult | undefined> {
    if (entry.learningBy[pid]) return entry.learningBy[pid];
    const p = org?.profiles.find((x) => x.id === pid);
    if (!p) return undefined;
    const node = nodes[entry.nodeId];
    const res = await learningApi.learningAnalyze({ node, move: entry.move, candidates: entry.candidates, reactionTree: entry.reactionTree, context: ctx, profileId: pid, belief: beliefs[pid] ?? p.belief });
    const key = ckey(entry.nodeId, entry.move.id);
    setCache((c) => ({ ...c, [key]: { ...c[key], learningBy: { ...c[key].learningBy, [pid]: res } } }));
    logInsights(res, entry.nodeId);
    return res;
  }

  async function switchProfile(pid: string) {
    if (pid === profileId) return;
    setPrevProfile(profileId);
    setProfileId(pid);
    const entry = focus.kind !== "world" ? cache[focus.key] : undefined;
    if (entry) await learningFor(entry, pid);
  }

  async function enter(entry: CacheEntry, worldId: string) {
    const l = entry.learningBy[profileId] ?? Object.values(entry.learningBy)[0];
    const shownIds = l ? l.selection.map((s) => s.worldId) : entry.candidates.slice(0, 3).map((w) => w.id);
    const shown = shownIds.map((id) => entry.candidates.find((w) => w.id === id)!).filter(Boolean);
    const existing = Object.values(nodes).find((n) => n.parentId === entry.nodeId && n.moveTaken?.id === entry.move.id && n.chosenWorldId === worldId);
    if (existing) {
      dispatch({ type: "tree/goto", nodeId: existing.id });
      setFocus({ kind: "world", nodeId: existing.id });
      return;
    }
    setStep(1);
    try {
      const parent = nodes[entry.nodeId];
      const tree = { ...game.tree, nodes: { ...nodes, [parent.id]: { ...parent, mechanisms: entry.mechanisms } } };
      const r = await api.chooseWorld({ tree, nodeId: parent.id, move: entry.move, worlds: shown.some((w) => w.id === worldId) ? shown : [...shown, entry.candidates.find((w) => w.id === worldId)!], worldId, context: ctx });
      dispatch({ type: "tree/set", tree: r.tree });
      setSuggest(r.suggestedMoves);
      setFocus({ kind: "world", nodeId: r.childNode.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStep(null);
    }
  }

  async function decideText(node: TreeNode, t: string) {
    setStep(0);
    try {
      const r = await api.parseMove({ state: node.state, text: t, context: ctx });
      const move = { ...r.move, id: `${r.move.id}-${node.id}-${Object.keys(cache).length}`, title: r.move.title || t };
      await run(node, move);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep(null);
    }
  }

  function feedback(i: StrategicInsight, kind: FeedbackKind, nodeId: string) {
    if (!belief) return;
    setBeliefs((b) => ({ ...b, [profileId]: applyFeedback(belief, i, kind, nodeId) }));
  }

  // ---- views ---------------------------------------------------------------
  const focusNode = focus.kind === "world" ? nodes[focus.nodeId] ?? nodes[game.tree.rootId] : null;
  const entry = focus.kind !== "world" ? cache[focus.key] : undefined;
  const learning = entry ? entry.learningBy[profileId] : undefined;

  return (
    <div className="ex">
      <header className="ex-top">
        <div>
          <p className="ex-kicker">{game.context.company.identity.name} · strategic question</p>
          <h1 className="ex-title">{nodes[game.tree.rootId].state.meta.strategicQuestion}</h1>
        </div>
        <div className="ex-top__right">
          {org && org.profiles.length > 0 && (
            <div className="ex-profile" role="group" aria-label="Leadership profile">
              <span className="ex-label">Leadership profile <span className="ex-tag">synthetic</span></span>
              <div className="ex-seg">
                {org.profiles.map((p) => (
                  <button key={p.id} className={p.id === profileId ? "is-on" : ""} onClick={() => void switchProfile(p.id)} title={p.description}>
                    {p.name.split(" — ")[0].replace("Leadership profile ", "Team ")}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button className="ex-link" onClick={() => dispatch({ type: "screen/set", screen: "compare" })}>Compare paths &amp; summary →</button>
        </div>
      </header>

      {error && <Notice tone="warning" title="Note">{error}</Notice>}

      <div className="ex-main">
        <aside className="ex-tree" aria-label="Strategy tree">
          <p className="ex-label">Strategy tree</p>
          <Tree nodes={nodes} rootId={game.tree.rootId} cache={cache} profileId={profileId} focus={focus} onFocus={(f) => {
            setFocus(f);
            if (f.kind === "world") dispatch({ type: "tree/goto", nodeId: f.nodeId });
            if (f.kind !== "world" && cache[f.key] && !cache[f.key].learningBy[profileId]) void learningFor(cache[f.key], profileId);
          }} />
          <p className="ex-legend"><span className="ex-dot ex-dot--world" /> World state <span className="ex-dot ex-dot--decision" /> Decision <span className="ex-dot ex-dot--future" /> Possible future</p>
        </aside>

        <section className="ex-focus">
          {step !== null && (
            <div className="ex-progress" role="status">
              {PROGRESS.map((p, i) => <p key={p} className={i < step ? "is-done" : i === step ? "is-now" : ""}>{p}</p>)}
            </div>
          )}

          {step === null && focusNode && (
            <WorldView
              node={focusNode}
              parent={focusNode.parentId ? nodes[focusNode.parentId] : undefined}
              cacheEntry={focusNode.parentId ? Object.values(cache).find((c) => c.nodeId === focusNode.parentId && c.move.id === focusNode.moveTaken?.id) : undefined}
              profileId={profileId}
              belief={belief}
              org={org}
              game={game}
              cur={cur}
              suggest={suggest}
              text={text}
              setText={setText}
              onRun={(m) => void run(focusNode, m)}
              onText={(t) => void decideText(focusNode, t)}
              onBuild={() => dispatch({ type: "screen/set", screen: "entry" })}
              onBriefing={() => dispatch({ type: "screen/set", screen: "briefing" })}
            />
          )}

          {step === null && entry && focus.kind === "decision" && (
            <DecisionView entry={entry} learning={learning} prev={prevProfile ? entry.learningBy[prevProfile] : undefined} org={org} profileId={profileId} nodes={nodes} cur={cur}
              onOpen={(worldId) => setFocus({ kind: "future", key: focus.key, worldId })}
              onFeedback={(i, k) => feedback(i, k, entry.nodeId)}
              feedbackOf={(id) => belief?.exploredInsights.find((x) => x.insightId === id)?.feedback} />
          )}

          {step === null && entry && focus.kind === "future" && (
            <FutureView entry={entry} worldId={focus.worldId} learning={learning} cur={cur} parent={nodes[entry.nodeId]} onEnter={() => void enter(entry, focus.worldId)} onBack={() => setFocus({ kind: "decision", key: focus.key })} />
          )}
        </section>
      </div>

      <footer className="ex-disclose">
        Leadership records are synthetic demo data · simulation and Analyst run as a deterministic mock in your browser · futures are hypothetical · plausibility is qualitative, not a forecast · financial figures depend on model assumptions.
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------

function logInsights(learning: LearningResult, nodeId: string) {
  const cur = load<(StrategicInsight & { nodeId: string; profileId: string })[]>(LS_INSIGHTS, []);
  const add = learning.insights.slice(0, 4).map((i) => ({ ...i, nodeId, profileId: learning.profileId }));
  save(LS_INSIGHTS, [...cur.filter((x) => !add.some((a) => a.id === x.id && a.profileId === x.profileId)), ...add].slice(-60));
}

function fmt(v: number, f: "money" | "int" | "pts", cur: string) {
  return f === "money" ? money(v, cur) : f === "int" ? String(Math.round(v)) : `${v.toFixed(2)} pts`;
}
function signed(v: number, f: "money" | "int" | "pts", cur: string) {
  return `${v >= 0 ? "+" : "−"}${fmt(Math.abs(v), f, cur)}`;
}

function selectedOf(entry: CacheEntry, learning: LearningResult | undefined) {
  const ids = learning ? learning.selection.map((s) => s.worldId) : entry.candidates.slice(0, 3).map((w) => w.id);
  return ids.map((id) => ({ w: entry.candidates.find((x) => x.id === id)!, sel: learning?.selection.find((s) => s.worldId === id) })).filter((x) => x.w);
}

function Tree({ nodes, rootId, cache, profileId, focus, onFocus }: { nodes: Record<string, TreeNode>; rootId: string; cache: Record<string, CacheEntry>; profileId: string; focus: Focus; onFocus: (f: Focus) => void }) {
  const isOn = (f: Focus) => JSON.stringify(f) === JSON.stringify(focus);
  const world = (n: TreeNode, depth: number): ReactElement => {
    const decisions = new Map<string, { move: Move; key: string }>();
    for (const c of Object.values(cache)) if (c.nodeId === n.id) decisions.set(c.move.id, { move: c.move, key: ckey(n.id, c.move.id) });
    for (const id of n.childIds) {
      const ch = nodes[id];
      if (ch?.moveTaken && !decisions.has(ch.moveTaken.id)) decisions.set(ch.moveTaken.id, { move: ch.moveTaken, key: ckey(n.id, ch.moveTaken.id) });
    }
    const f: Focus = { kind: "world", nodeId: n.id };
    return (
      <li key={n.id}>
        <button className={`ex-node ex-node--world ${isOn(f) ? "is-on" : ""}`} onClick={() => onFocus(f)}>
          <span className="ex-node__when">{n.state.meta.quarterLabel}</span>
          {n.parentId ? n.label ?? "Future world" : "World State 0 — today"}
        </button>
        {decisions.size > 0 && (
          <ul>
            {[...decisions.values()].map(({ move, key }) => {
              const entry = cache[key];
              const fd: Focus = { kind: "decision", key };
              const children = n.childIds.map((id) => nodes[id]).filter((c) => c?.moveTaken?.id === move.id);
              const sel = entry ? selectedOf(entry, entry.learningBy[profileId] ?? Object.values(entry.learningBy)[0]) : [];
              return (
                <li key={key}>
                  <button className={`ex-node ex-node--decision ${isOn(fd) ? "is-on" : ""}`} onClick={() => entry && onFocus(fd)} disabled={!entry}>
                    Decision: {move.title}
                  </button>
                  <ul>
                    {sel.map(({ w }) => {
                      const child = children.find((c) => c.chosenWorldId === w.id);
                      if (child) return world(child, depth + 2);
                      const ff: Focus = { kind: "future", key, worldId: w.id };
                      return (
                        <li key={w.id}>
                          <button className={`ex-node ex-node--future ${isOn(ff) ? "is-on" : ""}`} onClick={() => onFocus(ff)}>{w.title}</button>
                        </li>
                      );
                    })}
                    {children.filter((c) => !sel.some((s) => s.w.id === c.chosenWorldId)).map((c) => world(c, depth + 2))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };
  return <ul className="ex-treelist">{world(nodes[rootId], 0)}</ul>;
}

function PrimaryInsight({ i, onFeedback, fb }: { i: StrategicInsight; onFeedback: (k: FeedbackKind) => void; fb?: string }) {
  return (
    <article className="ex-insight">
      <p className="ex-label">The Analyst</p>
      <h2>{i.headline ?? i.title}</h2>
      <p>{i.leadershipContext}</p>
      <p className="ex-nextq"><span className="ex-label">Recommended next question</span>{i.suggestedResearchQuestion}</p>
      <div className="ex-fb">
        <span className="ex-muted">Was this useful?</span>
        {(["already_considered", "new_insight", "needs_investigation"] as FeedbackKind[]).map((k) => (
          <button key={k} className={fb === k ? "is-on" : ""} onClick={() => onFeedback(k)}>{k === "already_considered" ? "Already considered" : k === "new_insight" ? "New insight" : "Needs investigation"}</button>
        ))}
      </div>
      <details className="ex-details">
        <summary>Why the Analyst thinks so</summary>
        <ol className="ex-chain">{i.causalChain.map((c, k) => <li key={k}>{c}</li>)}</ol>
        <p className="ex-muted">{i.description} Evidence: {i.leadershipEvidenceRefs.join(", ") || "simulation only"}. {i.uncertainty}</p>
      </details>
    </article>
  );
}

function DecisionView({ entry, learning, prev, org, profileId, nodes, cur, onOpen, onFeedback, feedbackOf }: {
  entry: CacheEntry; learning?: LearningResult; prev?: LearningResult; org: LearningProfilesResult | null; profileId: string; nodes: Record<string, TreeNode>; cur: string;
  onOpen: (id: string) => void; onFeedback: (i: StrategicInsight, k: FeedbackKind) => void; feedbackOf: (id: string) => string | undefined;
}) {
  const sel = selectedOf(entry, learning);
  const top = learning?.insights.find((i) => i.classification !== "already_understood") ?? learning?.insights[0];
  const base = nodes[entry.nodeId].state.company.kpis;
  const profile = org?.profiles.find((p) => p.id === profileId);
  const changed = prev && learning && prev.selection.map((s) => s.worldId).join() !== learning.selection.map((s) => s.worldId).join();
  return (
    <div className="ex-stack">
      <div>
        <p className="ex-label">Decision</p>
        <h2 className="ex-h2">{entry.move.title}</h2>
      </div>
      {prev && learning && (
        <div className="ex-why">
          <p className="ex-label">Why did the selection {changed ? "change" : "stay similar"}?</p>
          <p><strong>Same company. Same decision. Same possible futures. Different learning needs.</strong> {profile?.description}</p>
        </div>
      )}
      <div className="ex-futures">
        {sel.map(({ w, sel: s }) => (
          <button key={w.id} className={`ex-future ex-future--${s?.role ?? "other"}`} onClick={() => onOpen(w.id)}>
            <span className="ex-future__tag">{s?.role === "reference" ? "Reference" : s?.role === "discovery" ? "Discovery" : "Risk to explore"} · plausibility {w.plausibility}</span>
            <strong>{w.title}</strong>
            <span>{learning?.candidates.find((c) => c.worldId === w.id)?.summary ?? w.narrative.split(". ")[0]}</span>
            <span className="ex-future__k">EBIT this quarter {signed((w.kpiPreview.ebitQ ?? base.ebitQ) - base.ebitQ, "money", cur)}</span>
            {s && <span className="ex-future__why">{s.whyThisMatters.split(". ").slice(0, 1).join(". ")}.</span>}
            <span className="ex-link">Explore this future →</span>
          </button>
        ))}
      </div>
      {top && <PrimaryInsight i={top} onFeedback={(k) => onFeedback(top, k)} fb={feedbackOf(top.id)} />}
      {learning && learning.insights.length > 1 && (
        <details className="ex-details">
          <summary>More insights ({learning.insights.length - 1})</summary>
          <ul className="ex-list">{learning.insights.filter((i) => i !== top).map((i) => <li key={i.id}><strong>{i.headline ?? i.title}</strong> <span className="ex-muted">{i.leadershipContext}</span></li>)}</ul>
        </details>
      )}
      {learning && (
        <details className="ex-details">
          <summary>How the Analyst chose these futures</summary>
          <p className="ex-muted">The Director built {entry.candidates.length} candidate futures from the stakeholders' reactions. A generic selection (plausibility and impact only) would show: {learning.baseline.map((b) => entry.candidates.find((w) => w.id === b.worldId)?.title).join(", ")}. {learning.comparison}</p>
        </details>
      )}
    </div>
  );
}

function FutureView({ entry, worldId, learning, cur, parent, onEnter, onBack }: { entry: CacheEntry; worldId: string; learning?: LearningResult; cur: string; parent: TreeNode; onEnter: () => void; onBack: () => void }) {
  const w = entry.candidates.find((x) => x.id === worldId);
  if (!w) return null;
  const s = learning?.selection.find((x) => x.worldId === worldId);
  const base = parent.state.company.kpis;
  return (
    <div className="ex-stack">
      <button className="ex-link" onClick={onBack}>← Back to the decision</button>
      <div>
        <p className="ex-label">Possible future · plausibility {w.plausibility} · hypothetical</p>
        <h2 className="ex-h2">{w.title}</h2>
        <p className="ex-lead">{learning?.candidates.find((c) => c.worldId === w.id)?.summary}</p>
      </div>
      <Chain world={w} />
      {s && <div className="ex-why"><p className="ex-label">Why explore it — for your leadership team</p><p>{s.whyThisMatters}</p></div>}
      <div className="ex-kpis">
        {KPI.slice(0, 3).map((k) => <div key={k.key}><span>{k.label}</span><strong>{signed((w.kpiPreview[k.key] ?? base[k.key]) - base[k.key], k.fmt, cur)}</strong><em>this quarter, model-calculated</em></div>)}
      </div>
      <Button variant="primary" size="lg" iconRight="arrow-right" onClick={onEnter}>Enter this world and decide what to do next</Button>
      <details className="ex-details"><summary>Full narrative and assumptions</summary><p className="ex-muted">{w.narrative}</p><ul className="ex-list">{(w.assumptions ?? []).map((a) => <li key={a.id}>{a.text}</li>)}</ul></details>
    </div>
  );
}

function Chain({ world }: { world: FutureWorld }) {
  const steps = world.causalTimeline.filter((s) => s.actorId === "player" || s.actorId === "surprise" || s.effects?.length).slice(0, 5);
  return (
    <div>
      <p className="ex-label">How did we get here?</p>
      <ol className="ex-flow">
        {steps.map((s) => (
          <li key={s.id}><span className="ex-flow__who">{s.actorId === "player" ? "Your decision" : s.actorId === "surprise" ? "Surprise" : "Stakeholder"}</span>{s.action}</li>
        ))}
      </ol>
    </div>
  );
}

function WorldView({ node, parent, cacheEntry, profileId, belief, org, game, cur, suggest, text, setText, onRun, onText, onBuild, onBriefing }: {
  node: TreeNode; parent?: TreeNode; cacheEntry?: CacheEntry; profileId: string; belief?: LeadershipBeliefState; org: LearningProfilesResult | null;
  game: ReturnType<typeof useGame>; cur: string; suggest: Move[]; text: string; setText: (t: string) => void;
  onRun: (m: Move) => void; onText: (t: string) => void; onBuild: () => void; onBriefing: () => void;
}) {
  const k = node.state.company.kpis;
  const isRoot = !node.parentId;
  const world = parent?.worlds?.find((w) => w.id === node.chosenWorldId) ?? cacheEntry?.candidates.find((w) => w.id === node.chosenWorldId);
  const learning = cacheEntry?.learningBy[profileId];
  const sel = learning?.selection.find((s) => s.worldId === node.chosenWorldId);
  const competitors = game.context.industry.competitors.slice(0, 3).map((c) => c.name).join(", ");
  const prio = game.context.company.internalPriorities?.[0];
  const plan = org?.preparedPlans?.[0];
  const actions = useMemo(() => buildActions(learning, suggest.length ? suggest : node.state.nextActions ?? []), [learning, suggest, node.state.nextActions]);

  async function runPlan() {
    if (!plan) return;
    const opts = game.entryOptions ?? (await api.entryOptions({ state: node.state, context: game.contextRef }));
    const actionsList = opts.decisions.flatMap((d) => d.options.find((o) => o.id === plan.selections[d.id])?.actions ?? []);
    onRun({ id: `plan-${plan.id}`, title: plan.title, posture: "attack", actions: actionsList, rationale: plan.summary, source: "default", assumptions: opts.defaults });
  }

  return (
    <div className="ex-stack">
      <div>
        <p className="ex-label">{isRoot ? "World State 0 · today" : `World state · ${node.state.meta.quarterLabel} · hypothetical`}</p>
        <h2 className="ex-h2">{isRoot ? `${game.context.company.identity.name} before entering ${game.context.country.name}` : node.label ?? "Future world"}</h2>
      </div>

      {isRoot ? (
        <div className="ex-cols">
          <div><p className="ex-label">External environment</p><p>{game.context.industry.name} in {game.context.country.name}. Main competitors: {competitors}. Strong seasonality and price-sensitive customers; incumbents are established and well known.</p></div>
          <div><p className="ex-label">Internal environment</p><p>{money(k.cash, cur)} available for the entry. {prio ? `Competing commitment: ${prio.title}.` : ""} No stores, brand awareness or local team in {game.context.country.name} yet.</p></div>
          <div><p className="ex-label">Leadership understanding <span className="ex-tag">synthetic records</span></p>
            <ul className="ex-list">{(belief?.assumptions ?? []).slice(0, 2).map((a) => <li key={a.id}>Assumes: {a.statement}</li>)}{(belief?.knownRisks ?? []).slice(0, 2).map((r) => <li key={r.text}>Already considered: {r.text}</li>)}{(belief?.openQuestions ?? []).slice(0, 1).map((q) => <li key={q.text}>Open: {q.text}</li>)}</ul>
          </div>
        </div>
      ) : (
        <>
          {world && <p className="ex-lead">{world.narrative.split(". ")[0].replace(/\.$/, "")}.</p>}
          {world && <Chain world={world} />}
          <div>
            <p className="ex-label">What changed compared with the previous world?</p>
            <div className="ex-kpis">
              {KPI.map((kk) => {
                const d = node.diffFromParent?.kpis.find((x) => x.key === kk.key);
                return <div key={kk.key}><span>{kk.label}</span><strong>{fmt(k[kk.key], kk.fmt, cur)}</strong><em>{d ? signed(d.delta, kk.fmt, cur) : "no change"}</em></div>;
              })}
            </div>
          </div>
          {sel && <div className="ex-why"><p className="ex-label">What should we learn?</p><p>{sel.whyThisMatters}</p></div>}
        </>
      )}

      <div className="ex-decide">
        <p className="ex-label">What would you do now?</p>
        {isRoot && node.childIds.length === 0 && plan ? (
          <>
            <button className="ex-plan" onClick={() => void runPlan()}>
              <span className="ex-label">From your organisation&rsquo;s records <span className="ex-tag">synthetic</span></span>
              <strong>{plan.title}</strong>
              <span className="ex-muted">{plan.summary}</span>
              <span className="ex-link">Explore this plan →</span>
            </button>
            <button className="ex-link" onClick={onBuild}>…or build the entry decision step by step (entry mode, footprint, pricing, channels, budget)</button>
          </>
        ) : (
          <>
            {learning?.nextQuestion && <p className="ex-nextq"><span className="ex-label">The Analyst&rsquo;s question</span>{learning.nextQuestion.question}</p>}
            <div className="ex-actions">
              {actions.map((a) => (
                <button key={a.title} className="ex-action" onClick={() => (a.move ? onRun(a.move) : onText(a.text!))}>
                  <strong>{a.title}</strong>
                  <span className="ex-muted">{a.why}</span>
                </button>
              ))}
              <button className="ex-action ex-action--quiet" onClick={() => onRun({ id: `keep-${node.id}-${Date.now() % 100000}`, title: "Continue without intervention", posture: "wait", actions: [{ lever: "none", action: "keep_plan", params: {}, timing: "now" }], rationale: "See how the world develops with the current strategy.", source: "default" })}>
                <strong>Continue without intervention</strong>
                <span className="ex-muted">See how the world develops if you keep the current plan.</span>
              </button>
            </div>
          </>
        )}
        <div className="ex-own">
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or describe your own decision, e.g. “Delay three store openings by six months and move the capital to e-commerce.”" />
          <Button onClick={() => text.trim() && onText(text.trim())} disabled={!text.trim()}>Explore my decision</Button>
        </div>
      </div>

      <details className="ex-details">
        <summary>Details: market, financials and leadership records</summary>
        <div className="ex-kpis">{KPI.map((kk) => <div key={kk.key}><span>{kk.label}</span><strong>{fmt(k[kk.key], kk.fmt, cur)}</strong></div>)}</div>
        <ul className="ex-list">{(belief?.assumptions ?? []).map((a) => <li key={a.id}>{a.id}: {a.statement} <span className="ex-tag">{a.status}</span> <span className="ex-muted">{a.sourceIds.join(", ")}</span></li>)}</ul>
        <button className="ex-link" onClick={onBriefing}>Open the full market intelligence briefing</button>
      </details>
    </div>
  );
}

interface Action { title: string; why: string; move?: Move; text?: string }
function buildActions(learning: LearningResult | undefined, suggested: Move[]): Action[] {
  const out: Action[] = [];
  for (const x of learning?.nextQuestion.experiments ?? []) {
    if (out.length >= 2 || /keep the current plan/i.test(x.moveText)) continue;
    out.push({ title: x.title, why: `${x.why}.`, text: x.moveText });
  }
  for (const m of suggested) {
    if (out.length >= 3) break;
    if (m.actions.every((a) => a.lever === "none") || out.some((o) => o.title === m.title)) continue;
    out.push({ title: m.title, why: m.rationale.split(". ")[0] || `A ${m.posture} move`, move: { ...m, id: `${m.id}-${Date.now() % 100000}` } });
  }
  return out;
}
