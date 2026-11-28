// Pure reducer for the app state. No side effects (persistence lives in store.tsx).
import { emptyEntryDraft, type Action, type AppState, type EntryDraft, type GameSession, type Screen } from "./types";

export const initialState: AppState = { screen: "start", game: null };

/** Screens other than Start need a game. */
export function guardScreen(screen: Screen, game: GameSession | null): Screen {
  return game ? screen : "start";
}

function withDraft(state: AppState, fn: (draft: EntryDraft, game: GameSession) => EntryDraft): AppState {
  if (!state.game) return state;
  return { ...state, game: { ...state.game, entryDraft: fn(state.game.entryDraft, state.game) } };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "game/started":
      return {
        screen: "briefing",
        game: {
          contextRef: action.contextRef,
          context: action.result.context,
          tree: action.result.tree,
          briefing: action.result.briefing,
          entryOptions: null,
          entryDraft: emptyEntryDraft(),
          pendingMove: null,
        },
      };

    case "game/reset":
      return initialState;

    case "screen/set":
      return { ...state, screen: guardScreen(action.screen, state.game) };

    case "entry/options-loaded": {
      if (!state.game) return state;
      const draft = state.game.entryDraft;
      return {
        ...state,
        game: {
          ...state.game,
          entryOptions: action.options,
          entryDraft: draft.defaults ? draft : { ...draft, defaults: action.options.defaults },
        },
      };
    }

    case "entry/select":
      return withDraft(state, (draft) => {
        const current = draft.selections[action.decisionId] ?? [];
        let next: string[];
        if (action.multi) {
          next = current.includes(action.optionId) ? current.filter((id) => id !== action.optionId) : [...current, action.optionId];
        } else {
          // Single choice: selecting the chosen option again clears it.
          next = current[0] === action.optionId ? [] : [action.optionId];
        }
        return { ...draft, selections: { ...draft.selections, [action.decisionId]: next } };
      });

    case "entry/custom":
      return withDraft(state, (draft) => {
        const parsed = { ...draft.parsed };
        // A changed text invalidates the earlier interpretation.
        if (parsed[action.decisionId] && parsed[action.decisionId]?.text !== action.text.trim()) delete parsed[action.decisionId];
        return { ...draft, custom: { ...draft.custom, [action.decisionId]: action.text }, parsed };
      });

    case "entry/parsed":
      return withDraft(state, (draft) => {
        const parsed = { ...draft.parsed };
        if (action.parsed) parsed[action.decisionId] = action.parsed;
        else delete parsed[action.decisionId];
        return { ...draft, parsed };
      });

    case "entry/cities":
      return withDraft(state, (draft) => ({ ...draft, cities: action.cities }));

    case "entry/default-edit":
      return withDraft(state, (draft) => ({
        ...draft,
        defaults:
          draft.defaults?.map((a) =>
            a.id === action.id
              ? // An edited default is now the player's own input (U1 provenance).
                { ...a, ...action.patch, provenance: "user_provided" as const, owner: "player" }
              : a,
          ) ?? null,
      }));

    case "entry/default-reset":
      return withDraft(state, (draft, game) => {
        const original = game.entryOptions?.defaults.find((a) => a.id === action.id);
        if (!original) return draft;
        return { ...draft, defaults: draft.defaults?.map((a) => (a.id === action.id ? original : a)) ?? null };
      });

    case "entry/committed":
      if (!state.game) return state;
      return { screen: "war-room", game: { ...state.game, pendingMove: action.move } };

    case "tree/set":
      if (!state.game) return state;
      return { ...state, game: { ...state.game, tree: action.tree } };

    case "tree/goto":
      if (!state.game || !state.game.tree.nodes[action.nodeId]) return state;
      return { ...state, game: { ...state.game, tree: { ...state.game.tree, currentId: action.nodeId } } };

    case "move/pending":
      if (!state.game) return state;
      return { ...state, game: { ...state.game, pendingMove: action.move } };

    default:
      return state;
  }
}
