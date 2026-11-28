// PROMPT_UPDATE_4: options → possible futures → next options. No numbers, minimal text.
import { useEffect, useState } from "react";
import { api, learningApi } from "../api/client";
import type { LearningProfilesResult } from "../../api/types";
import type { LearningResult } from "../../engine/learning";
import type { EntryOptions, FutureWorld, Move, ReactionTree, RoundResult, TreeNode } from "../../engine/types";
import { pathTo } from "../../engine/world/tree";
import { currentNode, useGame, useStore } from "../state/store";
import "./simple.css";

type Round = RoundResult & { candidates?: FutureWorld[]; learning?: LearningResult };
interface Pending { nodeId: string; move: Move; futures: FutureWorld[]; all: FutureWorld[]; reactionTree: ReactionTree; mechanisms: Round["mechanisms"]; learning?: LearningResult }
interface Option { title: string; line: string; move?: Move; text?: string }

const ENTRY: { title: string; line: string; sel: Record<string, string> }[] = [
  { title: "Start small", line: "One pilot store to test demand.", sel: { entry_mode: "greenfield", footprint: "pilot", positioning: "at_par", channels: "stores_ecommerce", budget_pace: "cautious" } },
  { title: "Regional cluster", line: "A few stores in the capital area.", sel: { entry_mode: "greenfield", footprint: "cluster", positioning: "at_par", channels: "stores_ecommerce", budget_pace: "planned" } },
  { title: "Online first", line: "Sell online, open stores later.", sel: { entry_mode: "online_first", footprint: "pilot", positioning: "at_par", channels: "ecommerce_click_collect", budget_pace: "cautious" } },
];

export function Simple() {
  const game = useGame();
  const { dispatch } = useStore();
  const ctx = game.contextRef;
  const node = currentNode(game);
  const [org, setOrg] = useState<LearningProfilesResult | null>(null);
  const [profileId, setProfileId] = useState("profile-a");
  const [pending, setPending] = useState<Pending | null>(null);
  const [lastLearning, setLastLearning] = useState<LearningResult | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [own, setOwn] = useState("");
  const [entryOpts, setEntryOpts] = useState<EntryOptions | null>(game.entryOptions);

  useEffect(() => {
    learningApi.learningProfiles({ context: ctx }).then(setOrg).catch(() => setOrg(null));
    if (!entryOpts) api.entryOptions({ state: game.tree.nodes[game.tree.rootId].state, context: ctx }).then(setEntryOpts).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const belief = org?.profiles.find((p) => p.id === profileId)?.belief;
  const isRoot = !node.parentId;

  function entryMove(i: number): Move | undefined {
    if (!entryOpts) return undefined;
    const e = ENTRY[i];
    return { id: `entry-${i}-${Date.now() % 100000}`, title: e.title, posture: "attack", actions: entryOpts.decisions.flatMap((d) => d.options.find((o) => o.id === e.sel[d.id])?.actions ?? []), rationale: e.line, source: "default", assumptions: entryOpts.defaults };
  }

  const options: Option[] = isRoot
    ? ENTRY.map((e, i) => ({ title: e.title, line: e.line, move: entryMove(i) }))
    : [
        ...(lastLearning
          ? lastLearning.nextQuestion.experiments.filter((x) => !/keep the current plan/i.test(x.moveText)).slice(0, 3).map((x) => ({ title: x.title, line: x.why.split(/[.;]/)[0] + ".", text: x.moveText }))
          : (node.state.nextActions ?? []).filter((m) => !m.actions.every((a) => a.lever === "none")).slice(0, 3).map((m) => ({ title: m.title, line: m.rationale.split(/[.;]/)[0] + ".", move: { ...m, id: `${m.id}-${Date.now() % 100000}` } }))),
        { title: "Carry on as planned", line: "Change nothing and see what happens.", move: { id: `keep-${node.id}-${Date.now() % 100000}`, title: "Carry on as planned", posture: "wait", actions: [{ lever: "none", action: "keep_plan", params: {}, timing: "now" }], rationale: "No change", source: "default" } },
      ];

  async function decide(o: Option) {
    setError(null);
    setBusy("Imagining how the market could respond…");
    try {
      let move = o.move;
      if (!move) {
        const p = await api.parseMove({ state: node.state, text: o.text!, context: ctx });
        move = { ...p.move, id: `${p.move.id}-${node.id}-${Date.now() % 100000}`, title: o.title };
      }
      const r = (await api.runRound({ node, move, context: ctx, profileId: belief ? profileId : undefined, belief } as never)) as Round;
      const all = r.candidates ?? r.worlds;
      const ids = r.learning ? r.learning.selection.map((s) => s.worldId) : r.worlds.map((w) => w.id);
      setPending({ nodeId: node.id, move, futures: ids.map((id) => all.find((w) => w.id === id)!).filter(Boolean), all, reactionTree: r.reactionTree, mechanisms: r.mechanisms, learning: r.learning });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function switchTeam(pid: string) {
    setProfileId(pid);
    if (!pending) return;
    const p = org?.profiles.find((x) => x.id === pid);
    const res = await learningApi.learningAnalyze({ node: game.tree.nodes[pending.nodeId], move: pending.move, candidates: pending.all, reactionTree: pending.reactionTree, context: ctx, profileId: pid, belief: p?.belief });
    setPending({ ...pending, learning: res, futures: res.selection.map((s) => pending.all.find((w) => w.id === s.worldId)!).filter(Boolean) });
  }

  async function choose(w: FutureWorld) {
    if (!pending) return;
    setBusy("Moving into this future…");
    try {
      const parent = game.tree.nodes[pending.nodeId];
      const tree = { ...game.tree, nodes: { ...game.tree.nodes, [parent.id]: { ...parent, mechanisms: pending.mechanisms } } };
      const r = await api.chooseWorld({ tree, nodeId: parent.id, move: pending.move, worlds: pending.futures, worldId: w.id, context: ctx });
      dispatch({ type: "tree/set", tree: r.tree });
      setLastLearning(pending.learning);
      setPending(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function goTo(n: TreeNode) {
    dispatch({ type: "tree/goto", nodeId: n.id });
    setPending(null);
  }

  const path = pathTo(game.tree, node.id);
  const summaryOf = (w: FutureWorld) => pending?.learning?.candidates.find((c) => c.worldId === w.id)?.summary ?? w.narrative.split(". ")[0] + ".";

  return (
    <div className="sm">
      <header className="sm-head">
        <h1>{game.tree.nodes[game.tree.rootId].state.meta.strategicQuestion}</h1>
        {org && org.profiles.length > 1 && (
          <div className="sm-team">
            {org.profiles.map((p) => (
              <button key={p.id} className={p.id === profileId ? "on" : ""} onClick={() => void switchTeam(p.id)}>{p.name.split(" — ")[0].replace("Leadership profile ", "Team ")}</button>
            ))}
          </div>
        )}
      </header>

      <nav className="sm-path" aria-label="Your path">
        {path.map((n, i) => (
          <span key={n.id}>
            {i > 0 && <span className="sm-arrow">→</span>}
            {n.moveTaken && <><em className="sm-dec">{n.moveTaken.title}</em><span className="sm-arrow">→</span></>}
            <button className={n.id === node.id ? "on" : ""} onClick={() => goTo(n)}>{n.parentId ? n.label ?? "Future" : "Today"}</button>
          </span>
        ))}
        {pending && <span><span className="sm-arrow">→</span><em>{pending.move.title}</em></span>}
      </nav>

      {error && <p className="sm-error">{error}</p>}
      {busy && <p className="sm-busy">{busy}</p>}

      {!busy && !pending && (
        <section>
          <h2>{isRoot ? "Choose how to enter" : "What do you do next?"}</h2>
          <div className="sm-grid">
            {options.map((o) => (
              <button key={o.title} className="sm-card" onClick={() => void decide(o)} disabled={!o.move && !o.text}>
                <strong>{o.title}</strong>
                <span>{o.line}</span>
              </button>
            ))}
          </div>
          <form className="sm-own" onSubmit={(e) => { e.preventDefault(); if (own.trim()) void decide({ title: own.trim().slice(0, 60), line: "", text: own.trim() }); }}>
            <input value={own} onChange={(e) => setOwn(e.target.value)} placeholder="…or write your own decision" />
          </form>
        </section>
      )}

      {!busy && pending && (
        <section>
          <h2>Possible futures</h2>
          <div className="sm-grid">
            {pending.futures.map((w, i) => (
              <button key={w.id} className={`sm-card sm-future ${i === 0 ? "top" : ""}`} onClick={() => void choose(w)}>
                {i === 0 && <small>Most worth exploring for your team</small>}
                <strong>{w.title}</strong>
                <span>{summaryOf(w)}</span>
              </button>
            ))}
          </div>
          <button className="sm-back" onClick={() => setPending(null)}>← Choose a different decision</button>
        </section>
      )}

      <footer className="sm-foot">Hypothetical futures · synthetic leadership data · runs in your browser</footer>
    </div>
  );
}
