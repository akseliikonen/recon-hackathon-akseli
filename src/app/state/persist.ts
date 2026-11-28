// localStorage persistence of the game (interface contract: key `recon.game.v1`).
import { GameTreeSchema } from "../../engine/schemas";
import { initialState } from "./reducer";
import { SCREENS, type AppState } from "./types";

export const STORAGE_KEY = "recon.game.v1";

interface Persisted {
  v: 1;
  savedAt: string;
  screen: AppState["screen"];
  game: AppState["game"];
}

export function loadState(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): AppState {
  if (!storage) return initialState;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return initialState;
    const data = JSON.parse(raw) as Partial<Persisted>;
    if (data.v !== 1 || !data.game) return initialState;
    // The tree is the part other code depends on structurally: validate it, drop the save if it is stale.
    const tree = GameTreeSchema.safeParse(data.game.tree);
    if (!tree.success || !data.game.context || !data.game.briefing) return initialState;
    const screen = SCREENS.includes(data.screen as AppState["screen"]) ? (data.screen as AppState["screen"]) : "briefing";
    return { screen, game: { ...data.game, tree: tree.data } };
  } catch {
    return initialState;
  }
}

/** Returns false when the write failed (quota, private mode); the game then lives in memory only. */
export function saveState(state: AppState, storage: Pick<Storage, "setItem" | "removeItem"> | undefined = safeStorage()): boolean {
  if (!storage) return false;
  try {
    if (!state.game) {
      storage.removeItem(STORAGE_KEY);
      return true;
    }
    const data: Persisted = { v: 1, savedAt: new Date().toISOString(), screen: state.screen, game: state.game };
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}
