// localStorage persistence of the game (interface contract: key `recon.game.v1`).
import { AssumptionSchema, EntryOptionsSchema, GameContextRefSchema, GameTreeSchema, MoveSchema } from "../../engine/schemas";
import { initialState } from "./reducer";
import { emptyEntryDraft, SCREENS, type AppState, type EntryDraft } from "./types";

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
    // Every later request carries the context ref, so a save without a valid one is unusable.
    const contextRef = GameContextRefSchema.safeParse(data.game.contextRef);
    if (!tree.success || !contextRef.success || !data.game.context || !data.game.briefing) return initialState;
    const screen = SCREENS.includes(data.screen as AppState["screen"]) ? (data.screen as AppState["screen"]) : "briefing";
    // The rest can be rebuilt, so it is defaulted rather than trusted.
    const entryOptions = EntryOptionsSchema.safeParse(data.game.entryOptions);
    const pendingMove = MoveSchema.safeParse(data.game.pendingMove);
    return {
      screen,
      game: {
        // Spread first: fields added to the session by later tasks survive a reload.
        ...data.game,
        contextRef: contextRef.data,
        tree: tree.data,
        entryOptions: entryOptions.success ? entryOptions.data : null,
        entryDraft: normaliseDraft(data.game.entryDraft),
        pendingMove: pendingMove.success ? pendingMove.data : null,
      },
    };
  } catch {
    return initialState;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A saved draft from an older build may miss fields; fill them in instead of crashing a screen. */
function normaliseDraft(raw: unknown): EntryDraft {
  const empty = emptyEntryDraft();
  if (!isRecord(raw)) return empty;
  const defaults = AssumptionSchema.array().safeParse(raw.defaults);
  const keep = (value: unknown, ok: (v: unknown) => boolean): Record<string, unknown> =>
    isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([, v]) => ok(v))) : {};
  const isStrings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
  const isParsed = (v: unknown) =>
    isRecord(v) &&
    typeof v.text === "string" &&
    typeof v.interpretation === "string" &&
    Array.isArray(v.warnings) &&
    AssumptionSchema.array().safeParse(v.requiredAssumptions).success &&
    MoveSchema.safeParse(v.move).success;
  return {
    selections: keep(raw.selections, isStrings) as EntryDraft["selections"],
    custom: keep(raw.custom, (v) => typeof v === "string") as EntryDraft["custom"],
    parsed: keep(raw.parsed, isParsed) as EntryDraft["parsed"],
    cities: Array.isArray(raw.cities) ? raw.cities.filter((c): c is string => typeof c === "string") : empty.cities,
    defaults: defaults.success ? defaults.data : null,
  };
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
