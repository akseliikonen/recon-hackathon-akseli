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

  useEffect(() => {
    if (lastSaved.current === state) return;
    lastSaved.current = state;
    setPersisted(saveState(state));
  }, [state]);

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
