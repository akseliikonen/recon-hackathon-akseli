import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createOpenRouterClient } from "../../src/engine/llm/openrouter";
import { CallBudget } from "../../src/engine/llm/types";

const schema = z.object({ answer: z.number(), label: z.string() });
const REQ = { agentId: "a1", tier: "fast" as const, system: "SYS", user: "USR", schema };

function reply(content: string, status = 200): Response {
  const body = status === 200 ? { choices: [{ message: { content } }] } : { error: { message: content } };
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface Seen {
  url: string;
  init: RequestInit;
  body: any;
}
function fakeFetch(handlers: Array<(seen: Seen) => Response | Promise<Response>>) {
  const seen: Seen[] = [];
  const fn = (async (url: any, init: any) => {
    const s: Seen = { url: String(url), init, body: JSON.parse(init.body) };
    seen.push(s);
    const h = handlers[Math.min(seen.length - 1, handlers.length - 1)];
    return h(s);
  }) as unknown as typeof fetch;
  return { fn, seen };
}
const make = (f: typeof fetch, extra: Record<string, unknown> = {}) =>
  createOpenRouterClient({
    apiKey: "sk-test",
    models: { fast: "m/fast", smart: "m/smart" },
    fetch: f,
    ...extra,
  });

describe("openrouter client", () => {
  it("sends an OpenAI-style JSON-mode request without PII and returns validated output", async () => {
    const { fn, seen } = fakeFetch([() => reply('{"answer": 4, "label": "x"}')]);
    const c = make(fn);
    const r = await c.completeJson({ ...REQ, tier: "smart" });
    expect(r).toEqual({ ok: true, value: { answer: 4, label: "x" } });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(seen[0].init.method).toBe("POST");
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer sk-test");
    expect(h["X-Title"]).toBe("ReCon War Game");
    expect(Object.keys(h).sort()).toEqual(["Authorization", "Content-Type", "X-Title"]);
    expect(seen[0].body.model).toBe("m/smart");
    expect(seen[0].body.response_format).toEqual({ type: "json_object" });
    expect(seen[0].body.messages[0]).toMatchObject({ role: "system" });
    expect(seen[0].body.messages[0].content).toContain("SYS");
    expect(seen[0].body.messages[1]).toEqual({ role: "user", content: "USR" });
    expect(c.calls).toBe(1);
  });

  it("uses the fast model for the fast tier", async () => {
    const { fn, seen } = fakeFetch([() => reply('{"answer":1,"label":"x"}')]);
    await make(fn).completeJson(REQ);
    expect(seen[0].body.model).toBe("m/fast");
  });

  it("repairs malformed JSON locally without a second LLM call", async () => {
    const { fn, seen } = fakeFetch([() => reply('```json\n{"answer": 2, "label": "y",}\n```')]);
    const r = await make(fn).completeJson(REQ);
    expect(r).toEqual({ ok: true, value: { answer: 2, label: "y" } });
    expect(seen).toHaveLength(1);
  });

  it("makes exactly one LLM repair attempt carrying the validation error, then succeeds", async () => {
    const { fn, seen } = fakeFetch([
      () => reply('{"answer": "not a number", "label": "y"}'),
      () => reply('{"answer": 7, "label": "y"}'),
    ]);
    const c = make(fn);
    const r = await c.completeJson(REQ);
    expect(r).toEqual({ ok: true, value: { answer: 7, label: "y" } });
    expect(seen).toHaveLength(2);
    const msgs = seen[1].body.messages;
    expect(msgs.map((m: any) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(msgs[2].content).toContain("not a number");
    expect(msgs[3].content).toContain("answer");
    expect(c.calls).toBe(2);
  });

  it("falls back ({ok:false}) when the single repair attempt is also invalid, never retrying again", async () => {
    const { fn, seen } = fakeFetch([() => reply("totally broken"), () => reply("still {broken")]);
    const r = await make(fn).completeJson(REQ);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^invalid_output/);
    expect(seen).toHaveLength(2);
  });

  it("irreparable JSON repaired by the LLM repair attempt is accepted", async () => {
    const { fn, seen } = fakeFetch([() => reply("I cannot do that"), () => reply('{"answer": 1, "label": "z"}')]);
    const r = await make(fn).completeJson(REQ);
    expect(r).toEqual({ ok: true, value: { answer: 1, label: "z" } });
    expect(seen).toHaveLength(2);
  });

  it("returns error 'timeout' when fetch hangs past timeoutMs (and aborts the request)", async () => {
    let aborted = false;
    const fn = ((_u: any, init: any) =>
      new Promise((_res, rej) => {
        init.signal.addEventListener("abort", () => {
          aborted = true;
          rej(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      })) as unknown as typeof fetch;
    const r = await make(fn).completeJson({ ...REQ, timeoutMs: 20 });
    expect(r).toEqual({ ok: false, error: "timeout" });
    expect(aborted).toBe(true);
  });

  it("times out even if the fetch implementation ignores the abort signal", async () => {
    const fn = (() => new Promise(() => {})) as unknown as typeof fetch;
    const r = await make(fn).completeJson({ ...REQ, timeoutMs: 20 });
    expect(r).toEqual({ ok: false, error: "timeout" });
  });

  it("uses the configured default timeout when the request has none", async () => {
    const fn = (() => new Promise(() => {})) as unknown as typeof fetch;
    const r = await make(fn, { timeoutMs: 15 }).completeJson(REQ);
    expect(r).toEqual({ ok: false, error: "timeout" });
  });

  it("maps HTTP errors and network errors to ok:false without leaking the key", async () => {
    const r1 = await make(fakeFetch([() => reply("rate limited", 429)]).fn).completeJson(REQ);
    expect(r1).toEqual({ ok: false, error: "http_429" });
    const boom = (async () => {
      throw new Error("connection refused sk-test");
    }) as unknown as typeof fetch;
    const r2 = await make(boom).completeJson(REQ);
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.error).toMatch(/^network/);
      expect(r2.error).not.toContain("sk-test");
    }
  });

  it("handles an empty or malformed completion envelope", async () => {
    const fn = (async () =>
      new Response(JSON.stringify({ choices: [] }), { status: 200 })) as unknown as typeof fetch;
    const r = await make(fn).completeJson(REQ);
    expect(r.ok).toBe(false);
  });

  it("enforces the call budget, including the repair request", async () => {
    const { fn, seen } = fakeFetch([() => reply("bad"), () => reply('{"answer":1,"label":"x"}')]);
    const budget = new CallBudget(1);
    const c = make(fn, { budget });
    const r1 = await c.completeJson(REQ);
    expect(r1).toEqual({ ok: false, error: "budget" }); // first call used the only slot; repair was refused
    expect(seen).toHaveLength(1);
    const r2 = await c.completeJson(REQ);
    expect(r2).toEqual({ ok: false, error: "budget" });
    expect(seen).toHaveLength(1);
    expect(c.calls).toBe(1);
  });
});
