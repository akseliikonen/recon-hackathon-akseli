import { describe, expect, it } from "vitest";
import { agentRng, createAgentRegistry, runAgent, toReactionTreeEntries, scoreActivations } from "../../src/engine/agents";
import { DEFAULTS } from "../../src/engine/config";
import { createMockLlm } from "../../src/engine/llm/mock";
import type { Mechanism } from "../../src/engine/types";
import { priceMove, seedContext, seedWorld } from "./helpers";

const game = seedContext("thansen", "auto-retail");
const state = seedWorld(game);
const reg = createAgentRegistry(game, state);
const move = priceMove(game.country.cities[0].id);
const director = reg.director.activation;

describe("Director activation", () => {
  it("activates at most maxActorsPerWave actors, competitors first for a price + store move", async () => {
    const res = await runAgent(director, { game, state, move, input: {}, wave: 0 }, createMockLlm(), agentRng(state, "director"));
    const ids = res.output.activations.map((a) => a.actorId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.length).toBeLessThanOrEqual(DEFAULTS.maxActorsPerWave);
    expect(ids.some((id) => game.industry.competitors.some((c) => c.id === id))).toBe(true);
    expect(res.output.stop).toBe(false);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of res.output.activations) expect(a.reason.length).toBeGreaterThan(0);
  });

  it("does not re-activate actors from earlier waves and stops on the last wave", async () => {
    const w0 = await runAgent(director, { game, state, move, input: {}, wave: 0 }, createMockLlm(), agentRng(state, "director"));
    const done = w0.output.activations.map((a) => a.actorId);
    const groups = reg.groupByAgent(done);
    const upstream = [];
    for (const g of groups) {
      const r = await runAgent(g.agent, { game, state, move, input: { actorIds: g.actorIds }, wave: 0 }, createMockLlm(), agentRng(state, g.agent.id));
      upstream.push(...toReactionTreeEntries(g.agent, r.output, 0, r.source));
    }
    const last = DEFAULTS.maxWaves - 1;
    const w = await runAgent(director, { game, state, move, input: { upstream, alreadyActivated: done }, wave: last }, createMockLlm(), agentRng(state, "director", last));
    for (const a of w.output.activations) expect(done).not.toContain(a.actorId);
    expect(w.output.stop).toBe(true);
  });

  it("with no move and no upstream nothing material happens → stop", () => {
    const scored = scoreActivations({ game, state, input: { upstream: [] }, wave: 1 });
    expect(scored.every((s) => s.reasons.every((r) => !r.startsWith("reacts to")))).toBe(true);
  });

  it("filters live activations: unknown ids dropped, duplicates removed, capped at 5", async () => {
    const ids = Object.keys(state.actors).slice(0, 7);
    const out = {
      wave: 9,
      activations: [{ actorId: "ghost", reason: "x", priority: 1 }, ...ids.map((id) => ({ actorId: id, reason: "x", priority: 2 })), { actorId: ids[0], reason: "dup", priority: 1 }],
      stop: false,
      rejections: [{ actorId: ids[0], optionId: "not-upstream", reason: "x" }],
      consistencyNotes: [],
    };
    const res = await runAgent(director, { game, state, move, input: {}, wave: 0 }, createMockLlm({ script: { director: out } }), agentRng(state, "director"));
    expect(res.mode).toBe("live");
    expect(res.output.wave).toBe(0);
    expect(res.output.activations.map((a) => a.actorId)).toEqual(ids.slice(0, 5));
    expect(res.output.rejections).toEqual([]);
    expect(res.warnings.join("\n")).toMatch(/ghost/);
  });

  it("internal stakeholders can be activated by upstream effects on the company (cross-group chains)", () => {
    const upstream = [
      {
        actorId: game.industry.partnerTypes[0].id,
        agentId: "channel_partners",
        group: "green" as const,
        wave: 0,
        source: "mock" as const,
        options: [
          { id: "o1", actorId: game.industry.partnerTypes[0].id, title: "Rent increase", description: "", action: "rent_increase", reactionType: "rent_increase", likelihood: 0.8, effects: [{ path: "company.operating.costMult", op: "mul" as const, value: 1.06, reason: "rent" }], rationale: "", evidence: [], confidence: "assumption" as const, visibility: "private" as const },
          { id: "o2", actorId: game.industry.partnerTypes[0].id, title: "Ignore", description: "", action: "ignore", reactionType: "ignore", likelihood: 0.2, effects: [], rationale: "", evidence: [], confidence: "assumption" as const, visibility: "public" as const },
        ],
      },
    ];
    const scored = scoreActivations({ game, state, input: { upstream }, wave: 1 });
    const internal = scored.filter((s) => state.actors[s.actorId].type === "internal");
    expect(internal.length).toBeGreaterThan(0);
    expect(internal[0].reasons.join(" ")).toMatch(/rent increase/i);
  });
});

describe("Director pattern titling + narratives", () => {
  const cands: Mechanism[] = [
    { id: "mech-1", title: "mech-1", chain: ["Incumbent price match", "Price war", "Falling margin"], frequency: 0.42, affectedKpis: ["grossMarginPct", "ebitQ"], evidence: [], trajectoryIds: ["t1", "t2"] },
    { id: "mech-2", title: "mech-2", chain: ["Landlord rent hike", "Higher opex"], frequency: 0.18, affectedKpis: ["opexQ"], evidence: [] },
  ];

  it("mock titles every candidate and keeps the code's numbers", async () => {
    const res = await runAgent(reg.director.patterns, { game, state, input: { candidates: cands } }, createMockLlm(), agentRng(state, "director.patterns"));
    expect(res.output.mechanisms.map((m) => m.id)).toEqual(["mech-1", "mech-2"]);
    expect(res.output.mechanisms[0].title).not.toBe("mech-1");
    expect(res.output.mechanisms[0].frequency).toBe(0.42);
  });

  it("live output may rename but never change frequencies, KPIs or trajectory ids", async () => {
    const live = {
      mechanisms: [{ ...cands[0], title: "Price war squeezes margin", frequency: 0.99, affectedKpis: ["cash"], trajectoryIds: ["tX"] }, { ...cands[0], id: "invented", title: "Invented" }],
      divergenceFactors: ["Whether the leader matches within a quarter"],
    };
    const res = await runAgent(reg.director.patterns, { game, state, input: { candidates: cands } }, createMockLlm({ script: { "director.patterns": live } }), agentRng(state, "director.patterns"));
    const m1 = res.output.mechanisms.find((m) => m.id === "mech-1")!;
    expect(m1.title).toBe("Price war squeezes margin");
    expect(m1.frequency).toBe(0.42);
    expect(m1.affectedKpis).toEqual(["grossMarginPct", "ebitQ"]);
    expect(m1.trajectoryIds).toEqual(["t1", "t2"]);
    expect(res.output.mechanisms.map((m) => m.id)).toEqual(["mech-1", "mech-2"]);
    expect(res.warnings.join(" ")).toMatch(/invented/);
  });

  it("narratives: one per selected world, unknown world ids dropped, missing ones filled", async () => {
    const worlds = [
      { worldId: "w-base", kind: "baseline" as const, simShare: 0.55, plausibility: "high" as const, reactions: [{ actorId: "a", actorName: "A", title: "A: Match prices", action: "price_match" }], kpiDelta: { revenueQ: 1000, cash: -500 } },
      { worldId: "w-risk", kind: "critical_risk" as const, simShare: 0.08, plausibility: "low" as const, reactions: [], surpriseTitles: ["Rate hike"] },
    ];
    const live = { worlds: [{ worldId: "w-base", title: "Live title", narrative: "n", newOpportunityHints: [] }, { worldId: "w-nope", title: "x", narrative: "x", newOpportunityHints: [] }] };
    const res = await runAgent(reg.director.narratives, { game, state, input: { worlds } }, createMockLlm({ script: { "director.narratives": live } }), agentRng(state, "director.narratives"));
    expect(res.output.worlds.map((w) => w.worldId)).toEqual(["w-base", "w-risk"]);
    expect(res.output.worlds[0].title).toBe("Live title");
    expect(res.output.worlds[1].narrative).toMatch(/Rate hike|rate hike/);
    const mock = await runAgent(reg.director.narratives, { game, state, input: { worlds } }, createMockLlm(), agentRng(state, "director.narratives"));
    expect(mock.output.worlds[0].narrative).toMatch(/revenue rises/i);
    expect(mock.output.worlds[0].narrative).toMatch(/uncalibrated/);
    expect(mock.output.worlds[0].narrative).not.toMatch(/probability/i);
  });
});
