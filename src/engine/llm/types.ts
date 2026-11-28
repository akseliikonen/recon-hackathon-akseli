/**
 * LLM layer contracts. Pure TypeScript: no Node built-ins, global `fetch` only (injectable).
 */
import type { ZodError, ZodType } from "zod";
import type { LlmMode, ModelTier } from "../types";

export interface LlmRequest<T> {
  /** Stable id of the calling agent (used for scripted mocks and tracing). */
  agentId: string;
  tier: ModelTier;
  system: string;
  user: string;
  /** Validates the model output; the caller owns its own mock fallback. */
  schema: ZodType<T>;
  /** Per HTTP request timeout; defaults to `DEFAULTS.llmTimeoutMs`. */
  timeoutMs?: number;
}

/**
 * `ok:false` is the fallback signal: the caller uses its own mock output and records a warning.
 * Known `error` values: "mock", "budget", "timeout", "http_<status>", "network: ...",
 * "invalid_output: ...", "empty_response".
 */
export type LlmResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Counts LLM calls and optionally refuses calls past `maxCalls` (PROMPT §7: <= 15 per decision). */
export class CallBudget {
  private used = 0;
  private max: number | undefined;

  constructor(maxCalls?: number) {
    this.max = maxCalls;
  }

  get calls(): number {
    return this.used;
  }

  get maxCalls(): number | undefined {
    return this.max;
  }

  /** Reserves one call. Returns false (and counts nothing) when the budget is exhausted. */
  tryTake(): boolean {
    if (this.max !== undefined && this.used >= this.max) return false;
    this.used += 1;
    return true;
  }

  /** Starts a new window (e.g. a new decision): zero the counter, optionally change the cap. */
  reset(maxCalls?: number): void {
    this.used = 0;
    if (maxCalls !== undefined) this.max = maxCalls;
  }
}

export interface LlmClient {
  completeJson<T>(req: LlmRequest<T>): Promise<LlmResult<T>>;
  readonly mode: LlmMode;
  /** Shared budget; the orchestrator calls `budget.reset(DEFAULTS.llmBudgetPerDecision)` per decision. */
  readonly budget: CallBudget;
  /** Calls made so far in the current budget window (live: HTTP requests incl. repair attempts). */
  readonly calls: number;
  readonly maxCalls: number | undefined;
  /** Env resolution warnings (e.g. live requested without a key). */
  readonly warnings: string[];
}

/** Compact, bounded description of a zod failure (sent to the model in the repair attempt). */
export function formatZodError(err: ZodError): string {
  const parts = err.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  const more = err.issues.length > 8 ? `; +${err.issues.length - 8} more` : "";
  return (parts.join("; ") + more).slice(0, 800);
}
