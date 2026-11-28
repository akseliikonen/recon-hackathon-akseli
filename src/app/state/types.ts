// App state shapes. The whole game lives client-side (PROMPT §3: stateless API).
import type {
  Assumption,
  Briefing,
  EntryDecision,
  EntryOptions,
  GameContext,
  GameContextRef,
  GameTree,
  Move,
} from "../../engine/types";
import type { NewGameResult, ParseMoveResult } from "../api/types";

/** Hash-routed screens (no path routing: the app must work from a static file). */
export type Screen = "start" | "briefing" | "entry" | "war-room" | "compare";
export const SCREENS: Screen[] = ["start", "briefing", "entry", "war-room", "compare"];

export type EntryDecisionId = EntryDecision["id"];

/** A custom free-text answer once the Strategy Analyst has interpreted it. */
export interface ParsedCustom extends ParseMoveResult {
  /** The text that was parsed (to detect stale interpretations). */
  text: string;
}

/** The player's in-progress answers on Entry setup. */
export interface EntryDraft {
  selections: Partial<Record<EntryDecisionId, string[]>>;
  custom: Partial<Record<EntryDecisionId, string>>;
  parsed: Partial<Record<EntryDecisionId, ParsedCustom>>;
  /** City ids from the country pack for the footprint decision. */
  cities: string[];
  /** Editable defaults; null until the entry options have loaded. */
  defaults: Assumption[] | null;
}

export interface GameSession {
  contextRef: GameContextRef;
  /** Resolved packs behind the game (Briefing inspector, labels, currency). */
  context: GameContext;
  /** The branching tree of world states. Nodes are immutable once created. */
  tree: GameTree;
  briefing: Briefing;
  entryOptions: EntryOptions | null;
  entryDraft: EntryDraft;
  /**
   * The move the war room should run next from `tree.currentId`.
   * Set by "Commit entry move"; later tasks set it from the decision board.
   */
  pendingMove: Move | null;
}

export interface AppState {
  screen: Screen;
  game: GameSession | null;
}

export type Action =
  | { type: "game/started"; contextRef: GameContextRef; result: NewGameResult }
  | { type: "game/reset" }
  | { type: "screen/set"; screen: Screen }
  | { type: "entry/options-loaded"; options: EntryOptions }
  | { type: "entry/select"; decisionId: EntryDecisionId; optionId: string; multi: boolean }
  | { type: "entry/custom"; decisionId: EntryDecisionId; text: string }
  | { type: "entry/parsed"; decisionId: EntryDecisionId; parsed: ParsedCustom | null }
  | { type: "entry/cities"; cities: string[] }
  | { type: "entry/default-edit"; id: string; patch: { text?: string; value?: Assumption["value"] } }
  | { type: "entry/default-reset"; id: string }
  | { type: "entry/committed"; move: Move }
  /** For the war room / compare tasks: replace the tree after a round or a branch. */
  | { type: "tree/set"; tree: GameTree }
  /** Jump to any node (back-navigation and branching). */
  | { type: "tree/goto"; nodeId: string }
  | { type: "move/pending"; move: Move | null };

export const emptyEntryDraft = (): EntryDraft => ({ selections: {}, custom: {}, parsed: {}, cities: [], defaults: null });
