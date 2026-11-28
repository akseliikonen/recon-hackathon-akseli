// React context + reducer. Persists to localStorage and keeps the screen in the URL hash.
import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from "react";
import type { GameSession } from "./types";
import type { TreeNode, WorldState } from "../../engine/types";
import { loadState, saveState } from "./persist";
import { guardScreen, reducer } from "./reducer";
import { SCREENS, type Action, type AppState, type Screen } from "./types";

interface Store {
  state: AppState;
  dispatch: Dispatch<Action>;
  /** False when localStorage rejected the last save. */
  persisted: boolean;
}

const StoreContext = createContext<Store | null>(null);

const SAVE_DEBOUNCE_MS = 300;

function screenFromHash(): Screen | null {
  const raw = window.location.hash.replace(/^#\/?/, "");
  return SCREENS.includes(raw as Screen) ? (raw as Screen) : null;
}

function init(): AppState {
  const loaded = loadState();
  const fromHash = screenFromHash();
  return fromHash ? { ...loaded, screen: guardScreen(fromHash, loaded.game) } : loaded;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, init);
  const [persisted, setPersisted] = useState(true);
  const lastSaved = useRef<AppState | null>(null);
  const latest = useRef(state);

  // Saves are debounced (typing in a field dispatches per keystroke; the save serialises the whole tree).
  useEffect(() => {
    latest.current = state;
    if (lastSaved.current === state) return;
    const save = () => {
      if (lastSaved.current === latest.current) return;
      lastSaved.current = latest.current;
      setPersisted(saveState(latest.current));
    };
    // A discarded game is removed from storage at once; it must never resurface after a reload.
    if (!state.game) {
      save();
      return;
    }
    const timer = window.setTimeout(save, SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Never lose the last change to a reload or a closed tab: flush the pending save.
  useEffect(() => {
    const flush = () => {
      if (lastSaved.current === latest.current) return;
      lastSaved.current = latest.current;
      saveState(latest.current);
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, []);

  // state → hash
  useEffect(() => {
    const target = `#/${state.screen}`;
    if (window.location.hash !== target) window.history.pushState(null, "", target);
    window.scrollTo(0, 0);
  }, [state.screen]);

  // hash → state (back/forward buttons, manual edits)
  useEffect(() => {
    const sync = () => {
      const screen = screenFromHash();
      if (screen) dispatch({ type: "screen/set", screen });
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const store = useMemo(() => ({ state, dispatch, persisted }), [state, persisted]);
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore must be used inside <StoreProvider>");
  return store;
}

/** The active game; screens that need one are only rendered when it exists. */
export function useGame(): GameSession {
  const { state } = useStore();
  if (!state.game) throw new Error("No active game");
  return state.game;
}

export function currentNode(game: GameSession): TreeNode {
  return game.tree.nodes[game.tree.currentId] ?? game.tree.nodes[game.tree.rootId];
}

export function currentWorld(game: GameSession): WorldState {
  return currentNode(game).state;
}
