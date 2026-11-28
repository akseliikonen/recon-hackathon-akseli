// PROMPT_UPDATE_3 §6: Strategic Setup — company, the organisational knowledge ReCon already has,
// the strategic question, one button. Technical choices live behind "Advanced setup".
import { useEffect, useState } from "react";
import { api, learningApi } from "../api/client";
import type { LearningProfilesResult } from "../../api/types";
import type { GameContextRef } from "../../engine/types";
import { useStore } from "../state/store";
import { Notice } from "../ui/primitives";
import { Start } from "./Start";
import "./explore.css";
import "./simple.css";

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
    <div className="sm-start">
      <p>Thansen · expanding into Finland</p>
      <h1>{question}</h1>
      {error && <Notice tone="error" title="Could not start">{error}</Notice>}
      <button className="sm-start__go" onClick={() => void begin()} disabled={busy}>{busy ? "Starting…" : "Start"}</button>
      <button className="ex-link" onClick={() => setAdvanced(true)} style={{ fontSize: 13, color: "var(--muted)" }}>Advanced setup</button>
    </div>
  );
}
