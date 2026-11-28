import { describe, expect, it } from "vitest";
import { agentRng, createAgentRegistry, createStepClock, runAgent, AGENT_SCOPES } from "../../src/engine/agents";
import { createMockLlm } from "../../src/engine/llm/mock";
import { createOpenRouterClient } from "../../src/engine/llm/openrouter";
import { isAllowedPath } from "../../src/engine/world/paths";
import { testContext, testWorldState } from "../fixtures";
import { priceMove, seedContext, seedWorld } from "./helpers";

const ctx = testContext();
const state = testWorldState();
const reg = createAgentRegistry(ctx, state);
const compA = reg.agentForActor("comp-a")!;

function option(id: string, effects: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id,
    actorId: "comp-a",
    title: `Alpha Mart ${id}`,
    description: "d",
    action: "price_match",
    reactionType: "price_match",
    likelihood: 0.5,
    effects,
    rationale: "r",
    evidence: [{ kind: "assumption", ref: "assumption", confidence: "assumption" }],
    confidence: "assumption",
    visibility: "public",
    ...extra,
  };
}

describe("runAgent: live → validate → repair → mock fallback", () => {
  it("malformed JSON from the LLM is repaired and used (mode live)", async () => {
    const good = { reactions: [{ actorId: "comp-a", observed: [], options: [option("a", []), option("b", [])] }] };
    const malformed = "```json\n" + JSON.stringify(good).replace(/}]}]}$/, "},]},]}") + "\n```";
    const llm = createMockLlm({ script: { [compA.id]: malformed } });
    const res = await runAgent(compA, { game: ctx, state, input: {} }, llm, agentRng(state, compA.id));
    expect(res.mode).toBe("live");
    expect(res.source).toBe("llm");
    expect(res.output.reactions[0].options).toHaveLength(2);
    expect(res.trace.mode).toBe("live");
  });

  it("irreparable output falls back to the seeded mock with a warning (mode fallback)", async () => {
    const llm = createMockLlm({ script: { [compA.id]: "I think they will match prices, honestly." } });
    const res = await runAgent(compA, { game: ctx, state, input: {} }, llm, agentRng(state, compA.id));
    expect(res.mode).toBe("fallback");
    expect(res.source).toBe("fallback");
    expect(res.warnings.some((w) => w.includes("LLM output unusable"))).toBe(true);
    expect(res.trace.warnings?.length).toBeGreaterThan(0);
    const mockRes = await runAgent(compA, { game: ctx, state, input: {} }, createMockLlm(), agentRng(state, compA.id));
    expect(res.output).toEqual(mockRes.output);
  });

  it("live client: two invalid replies (initial + one repair) → fallback, exactly 2 requests", async () => {
    let n = 0;
    const fetchFn = (async () => {
      n++;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"reactions": "nope"}' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const llm = createOpenRouterClient({ apiKey: "k", models: { fast: "f", smart: "s" }, fetch: fetchFn });
    const res = await runAgent(compA, { game: ctx, state, input: {} }, llm, agentRng(state, compA.id));
    expect(n).toBe(2);
    expect(res.mode).toBe("fallback");
    expect(res.output.reactions[0].options.length).toBeGreaterThanOrEqual(2);
  });

  it("out-of-scope effects proposed by an agent are rejected, in-scope ones kept", async () => {
    const effects = [
      { path: "market.priceLevelIndex", op: "mul", value: 0.98, reason: "ok" },
      { path: "actors.$self.kpis.priceIndex", op: "mul", value: 0.95, reason: "ok, own price" },
      { path: "company.kpis.cash", op: "add", value: -1_000_000, reason: "derived KPI" },
      { path: "company.strategy.positioning", op: "set", value: "premium", reason: "player-only" },
      { path: "company.operating.marketingQ", op: "add", value: 50_000, reason: "company-only" },
      { path: "actors.comp-b.posture", op: "set", value: "passive", reason: "another actor" },
      { path: "company.kpis.awareness", op: "add", value: 0.1, reason: "not in competitor scope" },
      { path: "actors.$self.posture", op: "set", value: "furious", reason: "not a posture" },
    ];
    const out = { reactions: [{ actorId: "comp-a", observed: [], options: [option("a", effects), option("b", [])] }] };
    const llm = createMockLlm({ script: { [compA.id]: out } });
    const res = await runAgent(compA, { game: ctx, state, input: {} }, llm, agentRng(state, compA.id));
    const kept = res.output.reactions[0].options[0].effects;
    expect(kept.map((e) => e.path)).toEqual(["market.priceLevelIndex", "actors.comp-a.kpis.priceIndex"]);
    expect(kept.every((e) => e.source === compA.id)).toBe(true);
    expect(res.warnings.filter((w) => w.includes("rejected"))).toHaveLength(6);
    expect(res.trace.effectsCount).toBe(2);
  });

  it("drops reactions for actors the agent does not play and fills missing ones from the mock", async () => {
    const out = { reactions: [{ actorId: "comp-b", observed: [], options: [option("a", []), option("b", [])] }] };
    const res = await runAgent(compA, { game: ctx, state, input: {} }, createMockLlm({ script: { [compA.id]: out } }), agentRng(state, compA.id));
    expect(res.output.reactions.map((r) => r.actorId)).toEqual(["comp-a"]);
    expect(res.warnings.join("\n")).toMatch(/dropped reaction for actor "comp-b"/);
    expect(res.warnings.join("\n")).toMatch(/no reaction for comp-a/);
  });

  it("off-menu actions become custom; option ids are renumbered deterministically", async () => {
    const out = { reactions: [{ actorId: "comp-a", observed: [], options: [option("x", [], { action: "nuke_market" }), option("y", [])] }] };
    const res = await runAgent(compA, { game: ctx, state, input: {} }, createMockLlm({ script: { [compA.id]: out } }), agentRng(state, compA.id));
    const opts = res.output.reactions[0].options;
    expect(opts[0].action).toBe("custom");
    expect(opts.map((o) => o.id)).toEqual(["opt-r0-w0-comp-a-1", "opt-r0-w0-comp-a-2"]);
  });

  it("budget exhaustion falls back to the mock", async () => {
    const llm = createMockLlm({ maxCalls: 0, script: { [compA.id]: { reactions: [] } } });
    const res = await runAgent(compA, { game: ctx, state, input: {} }, llm, agentRng(state, compA.id));
    expect(res.mode).toBe("fallback");
    expect(res.warnings[0]).toMatch(/budget/);
  });
});

describe("mock determinism", () => {
  const game = seedContext("thansen", "auto-retail");
  const world = seedWorld(game, 7);
  const registry = createAgentRegistry(game, world);
  const move = priceMove(game.country.cities[0].id);

  it("same seed + same inputs ⇒ identical outputs and traces for every actor agent", async () => {
    for (const agent of registry.actorAgents) {
      const run = () => runAgent(agent, { game, state: world, move, input: {}, clock: createStepClock(1000, 5) }, createMockLlm(), agentRng(world, agent.id));
      const [a, b] = [await run(), await run()];
      expect(a.output).toEqual(b.output);
      expect(a.trace).toEqual(b.trace);
    }
  });

  it("different seeds ⇒ different option sets somewhere", async () => {
    const other = seedWorld(game, 8);
    const outs = async (w: typeof world) => Promise.all(registry.actorAgents.map((a) => runAgent(a, { game, state: w, move, input: {} }, createMockLlm(), agentRng(w, a.id)).then((r) => r.output)));
    expect(await outs(world)).not.toEqual(await outs(other));
  });

  it("an actor's options do not depend on who else is played in the same call", async () => {
    const agent = registry.agentForActor(game.industry.customerSegments[0].id)!;
    const id = game.industry.customerSegments[0].id;
    const solo = await runAgent(agent, { game, state: world, move, input: { actorIds: [id] } }, createMockLlm(), agentRng(world, agent.id));
    const all = await runAgent(agent, { game, state: world, move, input: {} }, createMockLlm(), agentRng(world, agent.id));
    expect(all.output.reactions.find((r) => r.actorId === id)).toEqual(solo.output.reactions[0]);
  });

  it("mock options use menu actions, base-rate likelihoods and stay within scope", async () => {
    for (const agent of registry.actorAgents) {
      const res = await runAgent(agent, { game, state: world, move, input: {} }, createMockLlm(), agentRng(world, agent.id));
      expect(res.warnings).toEqual([]);
      for (const r of res.output.reactions) {
        const menu = game.industry.actionMenu.map((a) => a.id);
        for (const o of r.options) {
          expect(o.action === "custom" || menu.includes(o.action)).toBe(true);
          for (const e of o.effects) expect(isAllowedPath(e.path, AGENT_SCOPES[agent.role], { self: r.actorId, companyId: world.meta.companyId }), `${agent.id} ${e.path}`).toBe(true);
          expect(o.title).not.toMatch(/undefined|\[object/);
          expect(o.evidence.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("mock text varies across actors and is built from pack names", async () => {
    const titles = new Set<string>();
    for (const agent of registry.competitorAgents) {
      const res = await runAgent(agent, { game, state: world, move, input: {} }, createMockLlm(), agentRng(world, agent.id));
      const name = game.industry.competitors.find((c) => c.id === agent.actorIds![0])!.name;
      for (const o of res.output.reactions[0].options) {
        expect(o.title).toContain(name);
        titles.add(o.description);
      }
    }
    expect(titles.size).toBeGreaterThan(registry.competitorAgents.length);
  });
});

describe("trace", () => {
  it("records deterministic startedAt from the injected clock, wave, phase and actor ids", async () => {
    const clock = createStepClock(5000, 10);
    const res = await runAgent(compA, { game: ctx, state, input: {}, wave: 1, clock }, createMockLlm(), agentRng(state, compA.id, 1));
    expect(res.trace).toMatchObject({ id: "trace-r0-w1-competitor:comp-a", agentId: compA.id, group: "red", wave: 1, phase: "ACTORS_REACT", startedAt: 5000, durationMs: 10, mode: "mock", actorIds: ["comp-a"] });
  });

  it("without a clock, startedAt derives from round and wave", async () => {
    const s = testWorldState();
    s.meta.round = 3;
    const res = await runAgent(compA, { game: ctx, state: s, input: {}, wave: 2 }, createMockLlm(), agentRng(s, compA.id));
    expect(res.trace.startedAt).toBe(3_020_000);
  });
});
