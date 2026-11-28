import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createLlmClient } from "../../src/engine/llm/client";
import { createMockLlm } from "../../src/engine/llm/mock";
import { CallBudget } from "../../src/engine/llm/types";

const schema = z.object({ n: z.number() });
const REQ = { agentId: "agent-x", tier: "fast" as const, system: "s", user: "u", schema };

describe("CallBudget", () => {
  it("counts and refuses beyond max; reset reopens it", () => {
    const b = new CallBudget(2);
    expect([b.tryTake(), b.tryTake(), b.tryTake()]).toEqual([true, true, false]);
    expect(b.calls).toBe(2);
    b.reset(3);
    expect(b.calls).toBe(0);
    expect(b.maxCalls).toBe(3);
    const u = new CallBudget();
    for (let i = 0; i < 100; i++) expect(u.tryTake()).toBe(true);
  });
});

describe("mock llm", () => {
  it("returns {ok:false,error:'mock'} by default and never touches the network", async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("network used");
    }) as typeof fetch;
    try {
      const c = createMockLlm();
      expect(await c.completeJson(REQ)).toEqual({ ok: false, error: "mock" });
      expect(c.mode).toBe("mock");
      expect(c.calls).toBe(1);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("serves scripted responses by agentId, validating against the schema", async () => {
    const c = createMockLlm({ script: { "agent-x": [{ n: 1 }, { n: "bad" }, '```json\n{"n": 3,}\n```'] } });
    expect(await c.completeJson(REQ)).toEqual({ ok: true, value: { n: 1 } });
    const bad = await c.completeJson(REQ);
    expect(bad.ok).toBe(false);
    expect(await c.completeJson(REQ)).toEqual({ ok: true, value: { n: 3 } });
    // script exhausted -> default mock signal
    expect(await c.completeJson(REQ)).toEqual({ ok: false, error: "mock" });
    expect(c.requests.map((r) => r.agentId)).toEqual(Array(4).fill("agent-x"));
  });

  it("supports a function script and a single static value", async () => {
    const fnC = createMockLlm({ script: (req) => (req.agentId === "agent-x" ? { n: 9 } : undefined) });
    expect(await fnC.completeJson(REQ)).toEqual({ ok: true, value: { n: 9 } });
    expect(await fnC.completeJson({ ...REQ, agentId: "other" })).toEqual({ ok: false, error: "mock" });
    const stat = createMockLlm({ script: { "agent-x": { n: 5 } } });
    expect(await stat.completeJson(REQ)).toEqual({ ok: true, value: { n: 5 } });
    expect(await stat.completeJson(REQ)).toEqual({ ok: true, value: { n: 5 } });
  });

  it("enforces maxCalls with error 'budget'", async () => {
    const c = createMockLlm({ maxCalls: 2, script: () => ({ n: 1 }) });
    expect((await c.completeJson(REQ)).ok).toBe(true);
    expect((await c.completeJson(REQ)).ok).toBe(true);
    expect(await c.completeJson(REQ)).toEqual({ ok: false, error: "budget" });
    expect(c.calls).toBe(2);
    c.budget.reset(15);
    expect((await c.completeJson(REQ)).ok).toBe(true);
    expect(c.calls).toBe(1);
  });
});

describe("createLlmClient", () => {
  it("is the mock unless live is resolved", async () => {
    for (const env of [{}, { LLM_MODE: "live" }, { LLM_MODE: "mock", OPENROUTER_API_KEY: "k" }]) {
      const c = createLlmClient(env, {
        fetch: (() => {
          throw new Error("no network in mock mode");
        }) as typeof fetch,
      });
      expect(c.mode).toBe("mock");
      expect(await c.completeJson(REQ)).toEqual({ ok: false, error: "mock" });
    }
    expect(createLlmClient({ LLM_MODE: "live" }).warnings[0]).toContain("OPENROUTER_API_KEY");
  });

  it("is OpenRouter-backed in live mode with env models, and honours maxCalls", async () => {
    const urls: string[] = [];
    const models: string[] = [];
    const fn = (async (u: any, init: any) => {
      urls.push(String(u));
      models.push(JSON.parse(init.body).model);
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"n": 1}' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const c = createLlmClient(
      { LLM_MODE: "live", OPENROUTER_API_KEY: "k", MODEL_FAST: "x/fast" },
      { fetch: fn, maxCalls: 2 },
    );
    expect(c.mode).toBe("live");
    expect((await c.completeJson(REQ)).ok).toBe(true);
    expect((await c.completeJson(REQ)).ok).toBe(true);
    expect(await c.completeJson(REQ)).toEqual({ ok: false, error: "budget" });
    expect(urls).toHaveLength(2);
    expect(models[0]).toBe("x/fast");
    expect(c.calls).toBe(2);
    expect(c.maxCalls).toBe(2);
  });
});
