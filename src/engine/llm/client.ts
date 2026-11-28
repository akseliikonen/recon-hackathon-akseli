/**
 * LLM client entry point: `createLlmClient(env)` returns the mock client unless the env resolves
 * to live mode (LLM_MODE=live AND OPENROUTER_API_KEY set), in which case it is OpenRouter-backed.
 */
import { readEnv } from "../config";
import type { Env } from "../types";
import { createMockLlm } from "./mock";
import { createOpenRouterClient } from "./openrouter";
import { CallBudget, type LlmClient } from "./types";

export { CallBudget } from "./types";
export type { LlmClient, LlmRequest, LlmResult } from "./types";

export interface CreateLlmClientOptions {
  /** Injected fetch (tests). Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Call cap for the budget window (e.g. DEFAULTS.llmBudgetPerDecision). Unlimited when omitted. */
  maxCalls?: number;
  /** Per-request timeout override. */
  timeoutMs?: number;
}

export function createLlmClient(env: Env = {}, opts: CreateLlmClientOptions = {}): LlmClient {
  const resolved = readEnv(env);
  const budget = new CallBudget(opts.maxCalls);
  if (resolved.llmMode === "live" && resolved.openRouterApiKey) {
    return createOpenRouterClient({
      apiKey: resolved.openRouterApiKey,
      models: resolved.models,
      fetch: opts.fetch,
      timeoutMs: opts.timeoutMs,
      budget,
      warnings: resolved.warnings,
    });
  }
  return createMockLlm({ budget, warnings: resolved.warnings });
}
