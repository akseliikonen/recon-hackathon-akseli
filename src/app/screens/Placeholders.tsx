// Routed placeholders for the screens later tasks build: War room (round loop) and Compare & report.
// They show the state those tasks start from, so the hand-over is visible and testable.
import { money } from "../lib/format";
import { currentNode, useGame, useStore } from "../state/store";
import { FactTag } from "../ui/Fact";
import { Button, MicroLabel, Panel } from "../ui/primitives";
import "./placeholders.css";

export function WarRoom() {
  const game = useGame();
  const { dispatch } = useStore();
  const node = currentNode(game);
  const move = game.pendingMove;
  const cur = game.context.industry.currency;

  return (
    <div className="grid12 hold">
      <div className="span-8 hold__main">
        <header className="hold__head">
          <h1>{move ? "Entry move committed" : "War room"}</h1>
          <p>
            {move
              ? "The move below is ready to run. Actors react, the simulation samples trajectories, and three future worlds come back to choose from."
              : "No move is waiting. Make the entry decisions first."}
          </p>
        </header>

        {move ? (
          <Panel flush title={move.title} meta={<span className="mono">{move.actions.length} LEVER ACTIONS · POSTURE {move.posture.toUpperCase()}</span>}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Lever</th>
                  <th scope="col">Action</th>
                  <th scope="col">Parameters</th>
                  <th scope="col">Timing</th>
                </tr>
              </thead>
              <tbody>
                {move.actions.map((a, i) => (
                  <tr key={i}>
                    <th scope="row" className="mono hold__lever">{a.lever.toUpperCase()}</th>
                    <td className="mono">{a.action}</td>
                    <td className="mono hold__params">
                      {Object.entries(a.params)
                        .map(([k, v]) => `${k} ${typeof v === "number" && v >= 100_000 ? money(v, cur) : Array.isArray(v) ? v.join(", ") : v}`)
                        .join(" · ") || "—"}
                    </td>
                    <td className="mono muted">{a.timing.replace("_", " ").toUpperCase()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ) : null}

        {move?.assumptions && move.assumptions.length > 0 && (
          <Panel title="Assumptions travelling with the move" meta={<span className="mono">{move.assumptions.length}</span>}>
            <ul className="hold__assume">
              {move.assumptions.map((a) => (
                <li key={a.id}>
                  <span>
                    {a.text}
                    {a.value !== undefined && <span className="mono"> {String(a.value)}</span>}
                  </span>
                  <FactTag confidence={a.confidence} provenance={a.provenance} />
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <aside className="span-4 hold__side">
        <Panel title="Round loop" meta={<span className="mono">NEXT BUILD STEP</span>}>
          <ol className="hold__steps">
            {["Actors react", "Update world", "Company responds", "Next round"].map((s, i) => (
              <li key={s}>
                <span className="mono">{i + 2}</span>
                {s}
              </li>
            ))}
          </ol>
          <p className="hold__note">
            The war room is not built in this step. The game state it needs is in place: the tree at node <span className="mono">{node.id}</span> and the pending move.
          </p>
          <div className="hold__actions">
            <Button icon="arrow-left" onClick={() => dispatch({ type: "screen/set", screen: "entry" })}>
              Change the entry decisions
            </Button>
          </div>
        </Panel>
        <div className="hold__where">
          <MicroLabel>Current world state</MicroLabel>
          <span className="mono">
            {node.state.meta.quarterLabel} · ROUND {node.round} · CASH {money(node.state.company.kpis.cash, cur)}
          </span>
        </div>
      </aside>
    </div>
  );
}

export function Compare() {
  const game = useGame();
  const { dispatch } = useStore();
  const leaves = Object.values(game.tree.nodes).filter((n) => n.childIds.length === 0 && n.parentId !== null);
  return (
    <div className="grid12 hold">
      <div className="span-8 hold__main">
        <header className="hold__head">
          <h1>Compare paths</h1>
          <p>Comparing needs at least two paths through the tree. This game has {leaves.length === 0 ? "none yet" : leaves.length === 1 ? "one" : leaves.length}. The comparison and the decision memo arrive in a later build step.</p>
        </header>
        <div className="hold__actions">
          <Button icon="arrow-left" onClick={() => dispatch({ type: "screen/set", screen: game.pendingMove ? "war-room" : "entry" })}>
            Back to the game
          </Button>
        </div>
      </div>
    </div>
  );
}
