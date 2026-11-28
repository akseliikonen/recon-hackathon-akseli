// The active API instance + the mode signal. Screens import `api` from here and nothing else.
//
// Today: the hand-built fake (everything runs in the browser, so mode = "mock-in-browser").
// Later task: `setApi(realClient, "api")`, where the real client tries `fetch("./api/...")`
// and, on network failure / 404, falls back to `handleApi` in-browser and calls
// `setApiMode("mock-in-browser")`. No screen changes are needed for that swap.
import { useSyncExternalStore } from "react";
import { createRealApi } from "./real";
import type { LearningApi } from "./learningTypes";
import type { ApiMode, ReconApi } from "./types";

// PROMPT_UPDATE_2: the real engine (HTTP functions, else the same router in-browser). fake.ts stays for tests.
const real = createRealApi((m) => setApiMode(m));
let active: ReconApi = real;
let mode: ApiMode = "mock-in-browser";
export const learningApi: LearningApi = real;
const listeners = new Set<() => void>();

/** Stable facade: always delegates to the currently active implementation. */
export const api: ReconApi = {
  catalog: () => active.catalog(),
  newGame: (req) => active.newGame(req),
  entryOptions: (req) => active.entryOptions(req),
  entryPreview: (req) => active.entryPreview(req),
  parseMove: (req) => active.parseMove(req),
  suggestMoves: (req) => active.suggestMoves(req),
  runRound: (req) => active.runRound(req),
  moreFutures: (req) => active.moreFutures(req),
  chooseWorld: (req) => active.chooseWorld(req),
  report: (req) => active.report(req),
};

export function getApiMode(): ApiMode {
  return mode;
}

export function setApiMode(next: ApiMode): void {
  if (next === mode) return;
  mode = next;
  listeners.forEach((l) => l());
}

/** Swap the implementation (real client, test double). */
export function setApi(next: ReconApi, nextMode: ApiMode): void {
  active = next;
  setApiMode(nextMode);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook for the mode signal (header badge). */
export function useApiMode(): ApiMode {
  return useSyncExternalStore(subscribe, getApiMode, getApiMode);
}

export type { ApiMode, ReconApi } from "./types";
