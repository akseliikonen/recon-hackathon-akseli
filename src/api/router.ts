// API router shared by the Cloudflare Pages Function, the Vite dev middleware and the in-browser
// fallback. PROMPT §11 as amended by U11, plus POST /api/game/preview (entry year-1 preview).
//
// `handleApi(request, env)` validates the body with zod, calls one EngineFacade method and answers
// JSON. Errors are `{ error, details }`: 400 invalid input, 404 unknown path, 405 wrong method,
// 501 engine function not wired yet, 500 anything else.
import { z } from "zod";
import { DataError } from "../engine/data";
import {
  ChooseWorldRequestSchema,
  EntryOptionsRequestSchema,
  EntryPreviewRequestSchema,
  MoreFuturesRequestSchema,
  NewGameRequestSchema,
  ParseMoveRequestSchema,
  ReportRequestSchema,
  RunRoundRequestSchema,
  SuggestMovesRequestSchema,
  formatZodError,
} from "../engine/schemas";
import { createEngineFacade, type EngineFacade } from "./engine";
import type { Env } from "./env";
import { ApiHttpError } from "./errors";

export type { Env } from "./env";
export type { EngineFacade } from "./engine";

interface Route {
  method: "GET" | "POST";
  /** Path below /api, no trailing slash. */
  path: string;
  /** Body schema (POST only). */
  schema?: z.ZodType;
  call: (engine: EngineFacade, body: never) => unknown;
}

function post<S extends z.ZodType>(path: string, schema: S, call: (engine: EngineFacade, body: z.infer<S>) => unknown): Route {
  return { method: "POST", path, schema, call: call as Route["call"] };
}

/** Every endpoint. Exact match on method + path. */
export const ROUTES: readonly Route[] = [
  { method: "GET", path: "/health", call: () => ({ ok: true }) },
  { method: "GET", path: "/catalog", call: (e) => e.catalog() },
  post("/game/new", NewGameRequestSchema, (e, b) => e.newGame(b)),
  post("/game/entry-options", EntryOptionsRequestSchema, (e, b) => e.entryOptions(b)),
  post("/game/preview", EntryPreviewRequestSchema, (e, b) => e.entryPreview(b)),
  post("/move/parse", ParseMoveRequestSchema, (e, b) => e.parseMove(b)),
  post("/move/suggest", SuggestMovesRequestSchema, (e, b) => e.suggestMoves(b)),
  post("/round/run", RunRoundRequestSchema, (e, b) => e.runRound(b)),
  post("/round/more", MoreFuturesRequestSchema, (e, b) => e.moreFutures(b)),
  post("/round/choose", ChooseWorldRequestSchema, (e, b) => e.chooseWorld(b)),
  post("/report", ReportRequestSchema, (e, b) => e.report(b)),
];

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}

function fail(status: number, error: string, details?: unknown, extra?: Record<string, string>): Response {
  return json(details === undefined ? { error } : { error, details }, status, extra);
}

/**
 * Path below the API mount point: everything after the first "/api" segment, so the app also works
 * when it is served from a sub-path. Null when the URL has no /api segment.
 */
export function apiPath(pathname: string): string | null {
  const m = /(?:^|\/)api(\/.*)?$/.exec(pathname.replace(/\/+/g, "/"));
  if (!m) return null;
  const rest = (m[1] ?? "").replace(/\/+$/, "");
  return rest === "" ? "/" : rest;
}

async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; message: string }> {
  let text: string;
  try {
    text = await request.text();
  } catch (e) {
    return { ok: false, message: `Could not read the request body: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (text.trim() === "") return { ok: false, message: "The request body is empty; expected a JSON object." };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, message: `The request body is not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Handles one request. `engine` defaults to the real facade; tests inject a fake. */
export async function handleApi(request: Request, env: Env = {}, engine?: EngineFacade): Promise<Response> {
  try {
    const path = apiPath(new URL(request.url).pathname);
    if (path === null) return fail(404, "not_found", `No API at ${new URL(request.url).pathname}`);

    const matches = ROUTES.filter((r) => r.path === path);
    if (matches.length === 0) {
      return fail(404, "not_found", `Unknown endpoint ${path}. Known: ${ROUTES.map((r) => `${r.method} /api${r.path}`).join(", ")}`);
    }
    const route = matches.find((r) => r.method === request.method);
    if (!route) {
      const allow = matches.map((r) => r.method).join(", ");
      return fail(405, "method_not_allowed", `${request.method} is not allowed on /api${path}; use ${allow}`, { allow });
    }

    let body: unknown;
    if (route.schema) {
      const raw = await readJson(request);
      if (!raw.ok) return fail(400, "invalid_json", raw.message);
      const parsed = route.schema.safeParse(raw.value);
      if (!parsed.success) return fail(400, "invalid_request", formatZodError(parsed.error));
      body = parsed.data;
    }

    const result = await route.call(engine ?? createEngineFacade(env), body as never);
    return json(result);
  } catch (err) {
    if (err instanceof ApiHttpError) return fail(err.status, err.code, err.details ?? err.message);
    // Unknown pack ids, invalid uploaded company JSON: the caller's input, not a server fault.
    if (err instanceof DataError) return fail(400, "invalid_context", err.message);
    console.error("[api] unhandled error", err);
    return fail(500, "internal_error", err instanceof Error ? err.message : String(err));
  }
}
