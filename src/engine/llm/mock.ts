/**
 * Mock LlmClient: never touches the network. Default answer is `{ok:false, error:"mock"}`
 * so callers fall back to their own seeded mocks. Scripted responses exist for tests/wiring.
 */
import { repairJson } from "./repair";
import { CallBudget, formatZodError, type LlmClient, type LlmRequest, type LlmResult } from "./types";

/** A scripted reply: an object (validated), a string (repaired then validated) or undefined (= default mock). */
export type ScriptedReply = unknown;
export type MockScript =
  | Record<string, ScriptedReply | ScriptedReply[]>
  | ((req: LlmRequest<unknown>, callIndex: number) => ScriptedReply);

export interface MockLlmOptions {
  script?: MockScript;
  maxCalls?: number;
  budget?: CallBudget;
  warnings?: string[];
}

export interface MockLlmClient extends LlmClient {
  /** Every request the client received (requests refused by the budget are not recorded). */
  readonly requests: LlmRequest<unknown>[];
}

export function createMockLlm(opts: MockLlmOptions = {}): MockLlmClient {
  const budget = opts.budget ?? new CallBudget(opts.maxCalls);
  const requests: LlmRequest<unknown>[] = [];
  const cursors = new Map<string, number>();
  const script = opts.script;

  const pick = (req: LlmRequest<unknown>, idx: number): ScriptedReply => {
    if (!script) return undefined;
    if (typeof script === "function") return script(req, idx);
    // Own keys only: agentIds like "constructor" must not resolve to Object.prototype members.
    const entry = Object.hasOwn(script, req.agentId) ? script[req.agentId] : undefined;
    if (Array.isArray(entry)) {
      const c = cursors.get(req.agentId) ?? 0;
      cursors.set(req.agentId, c + 1);
      return entry[c];
    }
    return entry;
  };

  return {
    mode: "mock",
    budget,
    requests,
    warnings: opts.warnings ?? [],
    get calls() {
      return budget.calls;
    },
    get maxCalls() {
      return budget.maxCalls;
    },
    async completeJson<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
      if (!budget.tryTake()) return { ok: false, error: "budget" };
      requests.push(req as LlmRequest<unknown>);
      const reply = pick(req as LlmRequest<unknown>, requests.length - 1);
      if (reply === undefined) return { ok: false, error: "mock" };
      const raw = typeof reply === "string" ? repairJson(reply) : reply;
      const parsed = req.schema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: `invalid_output: ${formatZodError(parsed.error)}` };
      return { ok: true, value: parsed.data };
    },
  };
}
