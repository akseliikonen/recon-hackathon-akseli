// The real API client: tries the deployed functions (./api/...), and on network failure / 404
// runs the same router in the browser in mock mode (ReCon AGENTS §5). Same engine either way.
import { handleApi } from "../../api/router";
import { ApiError, type ApiMode, type ReconApi } from "./types";
import type { LearningApi } from "./learningTypes";

export function createRealApi(onMode: (m: ApiMode) => void): ReconApi & LearningApi {
  let network: boolean | undefined;
  async function parse<T>(r: Response): Promise<T> {
    const body = (await r.json().catch(() => ({}))) as { error?: string; details?: unknown };
    if (!r.ok) throw new ApiError(typeof body.details === "string" ? body.details : body.error ?? `HTTP ${r.status}`, r.status, body.details);
    return body as T;
  }
  async function call<T>(path: string, body?: unknown): Promise<T> {
    const init: RequestInit = body === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    if (network !== false) {
      try {
        const r = await fetch(`./api${path}`, init);
        const json = r.headers.get("content-type")?.includes("application/json");
        if (r.status !== 404 && json) {
          if (network === undefined) onMode("api");
          network = true;
          return await parse<T>(r);
        }
      } catch (e) {
        if (e instanceof ApiError) throw e;
      }
      network = false;
      onMode("mock-in-browser");
    }
    return parse<T>(await handleApi(new Request(`http://in-browser/api${path}`, init), {}));
  }
  return {
    catalog: () => call("/catalog"),
    newGame: (req) => call("/game/new", req),
    entryOptions: (req) => call("/game/entry-options", req),
    entryPreview: (req) => call("/game/preview", req),
    parseMove: (req) => call("/move/parse", req),
    suggestMoves: (req) => call("/move/suggest", req),
    runRound: (req) => call("/round/run", req),
    moreFutures: (req) => call("/round/more", req),
    chooseWorld: (req) => call("/round/choose", req),
    report: (req) => call("/report", req),
    learningProfiles: (req) => call("/learning/profiles", req),
    learningAnalyze: (req) => call("/learning/analyze", req),
    learningFeedback: (req) => call("/learning/feedback", req),
  };
}
