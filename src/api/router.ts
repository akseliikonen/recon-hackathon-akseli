// API router shared by the Cloudflare Pages Function, the Vite dev middleware and the in-browser
// fallback. PROMPT §11 as amended by U11, plus POST /api/game/preview (entry year-1 preview).
//
// `handleApi(request, env)` validates the body with zod, calls one EngineFacade method and answers
// JSON. Errors are `{ error, details }`: 400 invalid input, 404 unknown path, 405 wrong method,
// 501 engine function not wired yet, 500 anything else.
import { z } from "zod";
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
  LearningAnalyzeRequestSchema,
  LearningFeedbackRequestSchema,
  LearningProfilesRequestSchema,
  formatZodError,
} from "../engine/schemas";
import { createEngineFacade, type EngineFacade } from "./engine";
import type { Env } from "./env";
import { ApiHttpError } from "./errors";
import { checkMoveParams } from "./moveParams";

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
  post("/learning/profiles", LearningProfilesRequestSchema, (e, b) => e.learningProfiles(b)),
  post("/learning/analyze", LearningAnalyzeRequestSchema, (e, b) => e.learningAnalyze(b)),
  post("/learning/feedback", LearningFeedbackRequestSchema, (e, b) => e.learningFeedback(b)),
];

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}

function fail(status: number, error: string, details?: unknown, extra?: Record<string, string>): Response {
  return json(details === undefined ? { error } : { error, details }, status, extra);
}

/**
 * Path below `/api`: the URL path must be exactly `/api` or start with `/api/` (no sub-path mounts,
 * no slash collapsing). A trailing slash is ignored. Null when the path is not under /api.
 */
export function apiPath(pathname: string): string | null {
  const m = /^\/api(\/.*)?$/.exec(pathname);
  if (!m) return null;
  const rest = (m[1] ?? "").replace(/\/+$/, "");
  return rest === "" ? "/" : rest;
}

/** Largest request body accepted, in bytes (public endpoint; live mode spends an API key). */
export const MAX_BODY_BYTES = 1_500_000;

type BodyResult = { ok: true; value: unknown } | { ok: false; status: number; error: string; message: string };

/** Reads the body with a hard byte cap: Content-Length pre-check plus a counted stream read (chunked has no length). */
async function readJson(request: Request): Promise<BodyResult> {
  const tooLarge: BodyResult = { ok: false, status: 413, error: "payload_too_large", message: `The request body exceeds the ${MAX_BODY_BYTES} byte limit.` };
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) return tooLarge;

  let text = "";
  try {
    const reader = request.body?.getReader();
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          return tooLarge;
        }
        chunks.push(value);
      }
      const all = new Uint8Array(total);
      let at = 0;
      for (const c of chunks) {
        all.set(c, at);
        at += c.byteLength;
      }
      text = new TextDecoder().decode(all);
    }
  } catch (e) {
    return { ok: false, status: 400, error: "invalid_json", message: `Could not read the request body: ${e instanceof Error ? e.message : String(e)}` };
  }
  const bad = (message: string): BodyResult => ({ ok: false, status: 400, error: "invalid_json", message });
  if (text.trim() === "") return bad("The request body is empty; expected a JSON object.");
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return bad(`The request body is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const isJsonContentType = (ct: string | null) => ct !== null && /^application\/json\s*(;|$)/i.test(ct.trim());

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
      if (!isJsonContentType(request.headers.get("content-type"))) {
        return fail(415, "unsupported_media_type", "Send the body with Content-Type: application/json.");
      }
      const raw = await readJson(request);
      if (!raw.ok) return fail(raw.status, raw.error, raw.message);
      const parsed = route.schema.safeParse(raw.value);
      if (!parsed.success) return fail(400, "invalid_request", formatZodError(parsed.error));
      body = parsed.data;
      const move = (body as { move?: Parameters<typeof checkMoveParams>[0] }).move;
      if (move) {
        const issues = checkMoveParams(move);
        if (issues.length > 0) return fail(400, "invalid_request", issues.join("\n"));
      }
    }

    const result = await route.call(engine ?? createEngineFacade(env), body as never);
    return json(result);
  } catch (err) {
    if (err instanceof ApiHttpError) return fail(err.status, err.code, err.details ?? err.message);
    // Anything else is a server fault: log the detail with a reference, tell the caller only the reference.
    const id = correlationId();
    console.error(`[api] internal_error ${id}`, err);
    return fail(500, "internal_error", `Unexpected server error (reference ${id}).`);
  }
}

function correlationId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(16).slice(2, 10);
  }
}
