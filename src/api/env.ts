// Runtime env for the API (Cloudflare Pages `env`, Vite `loadEnv`, or `{}` in the browser).
import { readEnv as readEngineEnv, type ResolvedEnv } from "../engine/config";
import type { Env as EngineEnv } from "../engine/types";

/** Whatever the host hands over: bindings may be non-strings (KV, D1, ...), which are ignored. */
export type Env = Record<string, unknown>;

/** Keeps only the string variables the engine knows how to read. */
export function stringEnv(raw: Env | undefined | null): EngineEnv {
  const out: EngineEnv = {};
  for (const [k, v] of Object.entries(raw ?? {})) if (typeof v === "string") out[k] = v;
  return out;
}

/**
 * Resolved env: `LLM_MODE` defaults to "mock"; "live" only takes effect when OPENROUTER_API_KEY is set
 * (otherwise a warning is returned and mock is used).
 */
export function readEnv(raw?: Env | null): ResolvedEnv {
  return readEngineEnv(stringEnv(raw));
}
