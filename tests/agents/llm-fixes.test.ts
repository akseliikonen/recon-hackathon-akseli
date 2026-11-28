// Parked from the Part A review: shared per-agent deadline across the repair request,
// and prototype-safe script lookup in the mock client.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createMockLlm } from "../../src/engine/llm/mock";
import { createOpenRouterClient } from "../../src/engine/llm/openrouter";

const schema = z.object({ answer: z.number() });
const REQ = { agentId: "a1", tier: "fast" as const, system: "S", user: "U", schema };

function reply(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

describe("openrouter shared deadline", () => {
  it("the repair request shares the per-agent deadline instead of getting a fresh one", async () => {
    let n = 0;
    const fn = ((_u: unknown, init: { signal: AbortSignal }) => {
      n++;
      if (n === 1) return new Promise((res) => setTimeout(() => res(reply('{"answer":"not a number"}')), 60));
      return new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))));
    }) as unknown as typeof fetch;
    const c = createOpenRouterClient({ apiKey: "k", models: { fast: "f", smart: "s" }, fetch: fn });
    const t0 = performance.now();
    const r = await c.completeJson({ ...REQ, timeoutMs: 120 });
    const elapsed = performance.now() - t0;
    expect(r).toEqual({ ok: false, error: "timeout" });
    expect(n).toBe(2);
    // Old behaviour: 60 ms + a fresh 120 ms = ~180 ms. Shared deadline: ~120 ms.
    expect(elapsed).toBeLessThan(165);
  });

  it("a repair that answers before the shared deadline still succeeds", async () => {
    let n = 0;
    const fn = (() => {
      n++;
      return Promise.resolve(reply(n === 1 ? '{"answer":"x"}' : '{"answer":2}'));
    }) as unknown as typeof fetch;
    const c = createOpenRouterClient({ apiKey: "k", models: { fast: "f", smart: "s" }, fetch: fn });
    expect(await c.completeJson({ ...REQ, timeoutMs: 500 })).toEqual({ ok: true, value: { answer: 2 } });
  });
});

describe("mock script lookup", () => {
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("agentId %s does not hit Object.prototype", async (agentId) => {
    const llm = createMockLlm({ script: { other: { answer: 1 } } });
    expect(await llm.completeJson({ ...REQ, agentId })).toEqual({ ok: false, error: "mock" });
  });

  it("own script entries still work", async () => {
    const llm = createMockLlm({ script: { constructor: { answer: 3 } } as Record<string, unknown> });
    expect(await llm.completeJson({ ...REQ, agentId: "constructor" })).toEqual({ ok: true, value: { answer: 3 } });
  });
});
