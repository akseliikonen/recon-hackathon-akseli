// PROMPT_UPDATE_3 §6: Strategic Setup — company, the organisational knowledge ReCon already has,
// the strategic question, one button. Technical choices live behind "Advanced setup".
import { useEffect, useState } from "react";
import { api, learningApi } from "../api/client";
import type { LearningProfilesResult } from "../../api/types";
import type { GameContextRef } from "../../engine/types";
import { useStore } from "../state/store";
import { Button, Notice } from "../ui/primitives";
import { Start } from "./Start";
import "./explore.css";

const DEMO_REF: GameContextRef = { companyId: "thansen", countryCode: "FI", industryId: "auto-retail" };
const KIND_LABEL: Record<string, string> = {
  board_minutes: "Leadership meeting records",
  meeting_notes: "Leadership meeting records",
  memo: "Decision history and memos",
  strategy_plan: "Strategic plans and assumptions",
  public_report: "Company and market intelligence",
  intelligence: "Company and market intelligence",
};

export function Setup() {
  const { dispatch } = useStore();
  const [advanced, setAdvanced] = useState(false);
  const [question, setQuestion] = useState("How should Thansen expand into the Finnish market?");
  const [org, setOrg] = useState<LearningProfilesResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    learningApi.learningProfiles({ context: DEMO_REF }).then(setOrg).catch(() => setOrg(null));
  }, []);

  if (advanced) return <Start />;

  const kinds = [...new Set((org?.sources ?? []).map((s) => KIND_LABEL[s.kind] ?? "Organisational records"))];

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.newGame({ context: DEMO_REF, seed: 42, strategicQuestion: question.trim() });
      dispatch({ type: "game/started", contextRef: DEMO_REF, result });
      dispatch({ type: "screen/set", screen: "war-room" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="ex-setup">
      <p className="ex-kicker">ReCon · Adaptive Strategic Learning</p>
      <h1 className="ex-hero">Don&rsquo;t simulate more futures. Explore the futures that teach you the most.</h1>

      <section className="ex-card ex-setup__card">
        <div>
          <p className="ex-label">Company</p>
          <h2 className="ex-company">Thansen</h2>
          <p className="ex-muted">Danish auto parts, tyres, bikes and outdoor retailer · 172 stores in Denmark, Norway and Sweden · target market: Finland</p>
        </div>
        <div>
          <p className="ex-label">Organisational knowledge ReCon already has</p>
          <ul className="ex-ticks">
            {(kinds.length ? kinds : ["Leadership meeting records", "Decision history and memos", "Strategic plans and assumptions", "Company and market intelligence"]).map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        </div>
        <label className="ex-q">
          <span className="ex-label">Strategic question</span>
          <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        {error && <Notice tone="error" title="Could not start">{error}</Notice>}
        <Button variant="primary" size="lg" iconRight="arrow-right" loading={busy} loadingLabel="PREPARING WORLD STATE 0" onClick={() => void begin()} disabled={!question.trim()}>
          Begin strategic exploration
        </Button>
        <details className="ex-details">
          <summary>Data sources and settings</summary>
          <p className="ex-muted">{org?.notice ?? "Leadership records in this demo are synthetic and labelled as such."}</p>
          <ul className="ex-list">{(org?.sources ?? []).map((s) => <li key={s.id}>{s.title} <span className="ex-tag">{s.provenance.replace("_", " ")}</span></li>)}</ul>
          <p className="ex-muted">Market data: Finland country pack + auto-retail industry pack. Simulation runs in your browser with deterministic mock agents (seed 42).</p>
          <button className="ex-link" onClick={() => setAdvanced(true)}>Advanced setup (other companies, packs, seed)</button>
        </details>
      </section>
    </div>
  );
}
