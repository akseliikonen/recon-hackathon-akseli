/**
 * OpenRouter (OpenAI-compatible chat completions) client. Fetch-based, fetch injectable for tests.
 * Output pipeline: raw text -> repairJson -> zod validate -> ONE LLM repair attempt (sends the
 * validation error) -> `{ok:false}` so the caller falls back to its own mock.
 */
import { DEFAULTS } from "../config";
import type { ModelTier } from "../types";
import { repairJson } from "./repair";
import { CallBudget, formatZodError, type LlmClient, type LlmRequest, type LlmResult } from "./types";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const JSON_ONLY = "\n\nRespond with a single JSON object only. No prose, no code fences.";

export interface OpenRouterOptions {
  apiKey: string;
  models: Record<ModelTier, string>;
  fetch?: typeof fetch;
  /** Default per-request timeout when the request has none. */
  timeoutMs?: number;
  budget?: CallBudget;
  maxCalls?: number;
  warnings?: string[];
}

type Message = { role: "system" | "user" | "assistant"; content: string };
type RawResult = { ok: true; text: string } | { ok: false; error: string };

export function createOpenRouterClient(opts: OpenRouterOptions): LlmClient {
  const budget = opts.budget ?? new CallBudget(opts.maxCalls);
  const doFetch = (): typeof fetch => opts.fetch ?? globalThis.fetch;

  /**
   * Per-call deadline shared by the first request and the repair request (Part A review):
   * one AbortController and one timer for the whole `completeJson`, so the worst case is
   * `timeoutMs`, not 2 × `timeoutMs`. No wall-clock reads.
   */
  interface Deadline {
    signal: AbortSignal;
    expired: Promise<"timeout">;
    isExpired(): boolean;
    clear(): void;
  }

  function startDeadline(timeoutMs: number): Deadline {
    const ctrl = new AbortController();
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        done = true;
        ctrl.abort();
        resolve("timeout");
      }, timeoutMs);
    });
    return {
      signal: ctrl.signal,
      expired,
      isExpired: () => done,
      clear: () => {
        if (timer !== undefined) clearTimeout(timer);
      },
    };
  }

  /** One HTTP request: takes a budget slot, honours the shared deadline, returns the message text. */
  async function request(tier: ModelTier, messages: Message[], deadline: Deadline): Promise<RawResult> {
    if (deadline.isExpired()) return { ok: false, error: "timeout" };
    if (!budget.tryTake()) return { ok: false, error: "budget" };
    const work = (async (): Promise<RawResult> => {
      try {
        const res = await doFetch()(OPENROUTER_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${opts.apiKey}`,
            "Content-Type": "application/json",
            "X-Title": "ReCon War Game",
          },
          body: JSON.stringify({
            model: opts.models[tier],
            messages,
            response_format: { type: "json_object" },
          }),
          signal: deadline.signal,
        });
        if (!res.ok) return { ok: false, error: `http_${res.status}` };
        const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) return { ok: false, error: "empty_response" };
        return { ok: true, text: content };
      } catch (e) {
        if (deadline.signal.aborted || (e as { name?: string })?.name === "AbortError") {
          return { ok: false, error: "timeout" };
        }
        return { ok: false, error: `network: ${safeMessage(e, opts.apiKey)}` };
      }
    })();
    work.catch(() => {});
    const winner = await Promise.race([work, deadline.expired]);
    return winner === "timeout" ? { ok: false, error: "timeout" } : winner;
  }

  function validate<T>(req: LlmRequest<T>, text: string): { ok: true; value: T } | { ok: false; reason: string } {
    const json = repairJson(text);
    if (json === null) return { ok: false, reason: "response is not parseable as a JSON object" };
    const parsed = req.schema.safeParse(json);
    if (!parsed.success) return { ok: false, reason: formatZodError(parsed.error) };
    return { ok: true, value: parsed.data };
  }

  return {
    mode: "live",
    budget,
    warnings: opts.warnings ?? [],
    get calls() {
      return budget.calls;
    },
    get maxCalls() {
      return budget.maxCalls;
    },
    async completeJson<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
      const timeoutMs = req.timeoutMs ?? opts.timeoutMs ?? DEFAULTS.llmTimeoutMs;
      const messages: Message[] = [
        { role: "system", content: req.system + JSON_ONLY },
        { role: "user", content: req.user },
      ];
      const deadline = startDeadline(timeoutMs);
      try {
        return await attempt(req, messages, deadline);
      } finally {
        deadline.clear();
      }
    },
  };

  async function attempt<T>(req: LlmRequest<T>, messages: Message[], deadline: Deadline): Promise<LlmResult<T>> {
    const first = await request(req.tier, messages, deadline);
    if (!first.ok) return first;
    const v1 = validate(req, first.text);
    if (v1.ok) return { ok: true, value: v1.value };

    // Exactly one repair attempt, carrying the validation error.
    const repairMessages: Message[] = [
      ...messages,
      { role: "assistant", content: first.text },
      {
        role: "user",
        content:
          `Your previous reply was invalid: ${v1.reason}. ` +
          "Reply again with ONLY a corrected JSON object that satisfies the required schema.",
      },
    ];
    const second = await request(req.tier, repairMessages, deadline);
    if (!second.ok) return second;
    const v2 = validate(req, second.text);
    if (v2.ok) return { ok: true, value: v2.value };
    return { ok: false, error: `invalid_output: ${v2.reason}` };
  }
}

function safeMessage(e: unknown, secret: string): string {
  const m = e instanceof Error ? e.message : String(e);
  return (secret ? m.split(secret).join("***") : m).slice(0, 200);
}
