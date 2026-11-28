// App chrome: header (question, path plausibility, mode badge), phase rail, grid backdrop, status bar.
import { useEffect, useState, type ReactNode } from "react";
import type { Phase } from "../../engine/types";
import { useApiMode } from "../api/client";
import { plausibilityPct } from "../lib/format";
import { currentNode, useStore } from "../state/store";
import type { GameSession, Screen } from "../state/types";
import { Icon } from "../ui/Icon";
import { cx } from "../ui/primitives";
import { Tooltip } from "../ui/Tooltip";
import "./shell.css";

/** U4 honesty rule: the label and tooltip are fixed wording. */
export const PATH_PLAUSIBILITY_LABEL = "PATH PLAUSIBILITY (UNCALIBRATED)";
export const PATH_PLAUSIBILITY_TOOLTIP = "Frequency within generated simulations, not a calibrated forecast.";

type StepId = "SETUP" | Phase;
interface Step {
  id: StepId;
  label: string;
  screen: Screen;
  loop?: boolean;
}

/** The Atenos steps, named as in the challenge (PROMPT §1), plus setup. */
const STEPS: Step[] = [
  { id: "SETUP", label: "Setup", screen: "start" },
  { id: "BRIEFING", label: "Briefing", screen: "briefing" },
  { id: "ENTRY_SETUP", label: "Entry setup", screen: "entry" },
  { id: "CHOOSE_MOVE", label: "Choose move", screen: "war-room", loop: true },
  { id: "ACTORS_REACT", label: "Actors react", screen: "war-room", loop: true },
  { id: "UPDATE_WORLD", label: "Update world", screen: "war-room", loop: true },
  { id: "COMPANY_RESPONDS", label: "Company responds", screen: "war-room", loop: true },
  { id: "NEXT_ROUND", label: "Next round", screen: "war-room", loop: true },
  { id: "COMPARE", label: "Compare", screen: "compare" },
];

const LOOP_PHASES: StepId[] = ["CHOOSE_MOVE", "ACTORS_REACT", "UPDATE_WORLD", "COMPANY_RESPONDS", "NEXT_ROUND"];

/** Which step is "now" for a screen. The war room reads the phase from the current world state. */
export function activeStep(screen: Screen, game: GameSession | null): StepId {
  if (screen === "start" || !game) return "SETUP";
  if (screen === "briefing") return "BRIEFING";
  if (screen === "entry") return "ENTRY_SETUP";
  if (screen === "compare") return "COMPARE";
  const phase = currentNode(game).state.meta.phase;
  return LOOP_PHASES.includes(phase) ? phase : "ACTORS_REACT";
}

function canVisit(step: Step, game: GameSession | null): boolean {
  if (step.screen === "start") return true;
  if (!game) return false;
  if (step.screen === "briefing" || step.screen === "entry") return true;
  const played = Object.keys(game.tree.nodes).length > 1;
  if (step.screen === "war-room") return played || game.pendingMove !== null;
  return played;
}

function Header({ game }: { game: GameSession | null }) {
  const mode = useApiMode();
  const node = game ? currentNode(game) : null;
  return (
    <header className="hdr">
      <div className="hdr__brand">
        <span className="hdr__mark" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M1.5 9h4l3-6.5v13L11.5 9h5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" />
          </svg>
        </span>
        <span className="hdr__name">ReCon</span>
        <span className="hdr__sub">Adaptive Strategic Learning</span>
      </div>

      <div className="hdr__context">
        {game ? (
          <>
            <span className="hdr__route">
              <strong>{game.context.company.identity.name}</strong>
              <Icon name="arrow-right" size={12} />
              <strong>{game.context.country.name}</strong>
            </span>
            <span className="hdr__question" title={node?.state.meta.strategicQuestion}>
              {node?.state.meta.strategicQuestion}
            </span>
          </>
        ) : (
          <span className="hdr__question">Don&rsquo;t predict the future. Explore it before committing to it.</span>
        )}
      </div>

      <div className="hdr__right">
        {/* PROMPT_UPDATE_2 §19.6: no compounded path probabilities in the UI; show where we are instead. */}
        <Tooltip content="Current world state in the exploration tree. Plausibility is shown qualitatively per future, never as a compounded number." focusable className="readout">
          <span className="micro readout__label">EXPLORING</span>
          <span className={cx("mono", "readout__value", !node && "is-empty")}>{node ? `${node.state.meta.quarterLabel} · ${node.id.toUpperCase()}` : "—"}</span>
        </Tooltip>
        {mode === "mock-in-browser" ? (
          <Tooltip content="The API is not reachable, so the simulation runs in this browser with mock agents. No network, no keys.">
            <span className="badge badge--mock mono">MOCK · IN-BROWSER</span>
          </Tooltip>
        ) : (
          <span className="badge mono">API</span>
        )}
      </div>
    </header>
  );
}

function PhaseRail({ screen, game }: { screen: Screen; game: GameSession | null }) {
  const { dispatch } = useStore();
  const active = activeStep(screen, game);
  const activeIndex = STEPS.findIndex((s) => s.id === active);
  const node = game ? currentNode(game) : null;

  const renderStep = (step: Step) => {
    const index = STEPS.indexOf(step);
    const status = index === activeIndex ? "current" : index < activeIndex ? "done" : "todo";
    const enabled = canVisit(step, game) && status !== "current";
    return (
      <li key={step.id} className={cx("rail__step", `is-${status}`)}>
        <button type="button" disabled={!enabled} aria-current={status === "current" ? "step" : undefined} onClick={() => dispatch({ type: "screen/set", screen: step.screen })}>
          <span className="rail__dot" aria-hidden="true" />
          {step.label}
        </button>
      </li>
    );
  };

  return (
    <nav className="rail" aria-label="Game steps">
      <div className="frame rail__inner">
        <ol className="rail__steps">
          {STEPS.filter((s) => !s.loop && s.id !== "COMPARE").map(renderStep)}
          <li className="rail__loop">
            <ol className="rail__steps" aria-label="Round loop, repeats every quarter">
              {STEPS.filter((s) => s.loop).map(renderStep)}
            </ol>
            <Tooltip content="These five steps repeat every round. One round is one quarter.">
              <span className="rail__loopmark">
                <Icon name="loop" size={12} />
              </span>
            </Tooltip>
          </li>
          {STEPS.filter((s) => s.id === "COMPARE").map(renderStep)}
        </ol>
        <div className="rail__clock mono">
          {node ? (
            <>
              <span>ROUND {node.round}</span>
              <span className="rail__sep" aria-hidden="true" />
              <span className="rail__quarter">{node.state.meta.quarterLabel}</span>
            </>
          ) : (
            <span>NO GAME LOADED</span>
          )}
        </div>
      </div>
      <div className="frame ruler" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="mono">
            {String(i + 1).padStart(2, "0")}
          </span>
        ))}
      </div>
    </nav>
  );
}

/** The faint 12-column grid every screen sits on, with row coordinates in the left margin. */
function GridBackdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="frame backdrop__cols">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} />
        ))}
      </div>
      <div className="backdrop__rows mono">
        {"ABCDEFGHIJKL".split("").map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
    </div>
  );
}

function StatusBar({ game }: { game: GameSession | null }) {
  const { dispatch, persisted } = useStore();
  const [confirming, setConfirming] = useState(false);
  const node = game ? currentNode(game) : null;

  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirming]);

  return (
    <footer className="status">
      <div className="status__left mono">
        {game && node ? (
          <>
            <span>GAME {game.tree.gameId}</span>
            <span>SEED {String(node.state.meta.seed)}</span>
            <span>NODE {node.id}</span>
            <span className={cx(!persisted && "tone-amber")}>{persisted ? "SAVED IN THIS BROWSER" : "NOT SAVED · THIS GAME LIVES IN THIS TAB ONLY"}</span>
          </>
        ) : (
          <span>READY</span>
        )}
      </div>
      <div className="status__right">
        {game &&
          (confirming ? (
            <span className="status__confirm">
              Discard this game and its tree?
              <button type="button" className="status__link status__link--danger" onClick={() => (setConfirming(false), dispatch({ type: "game/reset" }))}>
                Discard
              </button>
              <button type="button" className="status__link" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="status__link" onClick={() => setConfirming(true)}>
              New game
            </button>
          ))}
        {game && <span className="status__motto">Don&rsquo;t predict the future. Explore it before committing to it.</span>}
      </div>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { state } = useStore();
  // PROMPT_UPDATE_3 §19: the leadership-facing views drop the grid, phase rail and technical status bar.
  const simple = !state.game || state.screen === "war-room" || state.screen === "compare";
  if (simple)
    return (
      <div className="shell shell--simple">
        <div className="shell__top">
          <Header game={state.game} />
        </div>
        <main className="frame page" id="main">
          {children}
        </main>
        {state.game && <SimpleFooter />}
      </div>
    );
  return (
    <div className="shell">
      <GridBackdrop />
      <div className="shell__top">
        <Header game={state.game} />
        <PhaseRail screen={state.screen} game={state.game} />
      </div>
      <main className="frame page" id="main">
        {children}
      </main>
      <StatusBar game={state.game} />
    </div>
  );
}

function SimpleFooter() {
  const { dispatch } = useStore();
  const [confirming, setConfirming] = useState(false);
  return (
    <footer className="status">
      <div className="status__left" />
      <div className="status__right">
        {confirming ? (
          <span className="status__confirm">
            Discard this exploration?
            <button type="button" className="status__link status__link--danger" onClick={() => (setConfirming(false), dispatch({ type: "game/reset" }))}>Discard</button>
            <button type="button" className="status__link" onClick={() => setConfirming(false)}>Keep</button>
          </span>
        ) : (
          <button type="button" className="status__link" onClick={() => setConfirming(true)}>New exploration</button>
        )}
      </div>
    </footer>
  );
}
