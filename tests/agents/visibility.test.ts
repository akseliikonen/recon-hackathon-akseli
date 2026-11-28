import { describe, expect, it } from "vitest";
import { agentRng, createAgentRegistry, runAgent, toReactionTreeEntries, visibleUpstream } from "../../src/engine/agents";
import { createMockLlm } from "../../src/engine/llm/mock";
import type { ReactionTreeEntry } from "../../src/engine/types";
import { testContext, testMove, testWorldState } from "../fixtures";
import { SEED_PACKS, priceMove, seedContext, seedWorld } from "./helpers";

/** Patterns for a money value as a whole number (digit boundaries, so 45000000 doesn't match 450000000). */
const money = (n: number) => [String(n), n.toLocaleString("en-US")].map((s) => new RegExp(`(?<![\\d.,])${s.replace(/[.,]/g, "\\$&")}(?![\\d.,]*\\d)`));

describe("prompt visibility (U3)", () => {
  it("a competitor prompt does not contain the company's cash (fixture world)", () => {
    const ctx = testContext();
    const state = testWorldState();
    const reg = createAgentRegistry(ctx, state);
    const p = reg.agentForActor("comp-a")!.buildPrompt({ game: ctx, state, input: {}, move: testMove() });
    const text = p.system + p.user;
    for (const re of money(state.company.kpis.cash)) expect(text).not.toMatch(re);
    expect(text).not.toMatch(/"cash":\s*15/);
    expect(text).not.toContain(state.meta.strategicQuestion);
    expect(text).not.toContain(testMove().rationale);
  });

  it.each(SEED_PACKS)("competitor prompts hide cash, financing, plans and the strategic question ($companyId)", ({ companyId, industryId }) => {
    const game = seedContext(companyId, industryId);
    const state = seedWorld(game);
    state.company.kpis.cash = 31_415_926;
    const move = priceMove(game.country.cities[0].id);
    const reg = createAgentRegistry(game, state);
    for (const agent of reg.competitorAgents) {
      const p = agent.buildPrompt({ game, state, input: {}, move });
      const text = p.system + p.user;
      for (const re of [...money(31_415_926), ...money(game.company.financials.cash.value)]) expect(text, agent.id).not.toMatch(re);
      expect(text).not.toContain("7777777");
      expect(text).not.toContain("raise_capital");
      expect(text).not.toContain(move.rationale);
      expect(text).not.toContain(state.meta.strategicQuestion);
      // ...but the public face of the move is observable.
      expect(text).toContain("open_stores");
      expect(text).toContain("price_cut");
    }
  });

  it("internal departments see cash, the full move and the strategic question", () => {
    const game = seedContext("thansen", "auto-retail");
    const state = seedWorld(game);
    state.company.kpis.cash = 31_415_926;
    const reg = createAgentRegistry(game, state);
    const p = reg.agentForActor("cfo")!.buildPrompt({ game, state, input: {}, move: priceMove(game.country.cities[0].id) });
    const text = p.user;
    expect(text).toContain("31415926");
    expect(text).toContain("7777777");
    expect(text).toContain(state.meta.strategicQuestion);
  });

  it("customer, partner and regulator prompts never include company cash", () => {
    const game = seedContext("thansen", "auto-retail");
    const state = seedWorld(game);
    state.company.kpis.cash = 31_415_926;
    const reg = createAgentRegistry(game, state);
    for (const id of ["customer_demand", "channel_partners", "regulator_public"]) {
      const agent = reg.actorAgents.find((a) => a.id === id)!;
      const p = agent.buildPrompt({ game, state, input: {}, move: priceMove(game.country.cities[0].id) });
      expect(p.user, id).not.toContain("31415926");
      expect(p.user, id).not.toContain(state.meta.strategicQuestion);
    }
  });

  it("a partner's private upstream option is not shown to competitors and cannot be referenced", async () => {
    const game = seedContext("thansen", "auto-retail");
    const state = seedWorld(game);
    const reg = createAgentRegistry(game, state);
    const partnerId = game.industry.partnerTypes[0].id;
    const competitorId = game.industry.competitors[0].id;
    const upstream: ReactionTreeEntry[] = [
      {
        actorId: partnerId,
        agentId: "channel_partners",
        group: "green",
        wave: 0,
        source: "mock",
        options: [
          { id: "opt-secret", actorId: partnerId, title: "Secret rent hike 9.99%", description: "private", action: "rent_increase", reactionType: "rent_increase", likelihood: 0.5, effects: [{ path: "company.operating.costMult", op: "mul", value: 1.0999, reason: "rent" }], rationale: "r", evidence: [], confidence: "assumption", visibility: "private" },
          { id: "opt-public", actorId: partnerId, title: "Public statement", description: "public", action: "ignore", reactionType: "ignore", likelihood: 0.5, effects: [], rationale: "r", evidence: [], confidence: "assumption", visibility: "public" },
        ],
      },
    ];
    const comp = reg.agentForActor(competitorId)!;
    const p = comp.buildPrompt({ game, state, input: { upstream }, wave: 1 });
    expect(p.user).not.toContain("opt-secret");
    expect(p.user).not.toContain("Secret rent hike");
    expect(p.user).toContain("opt-public");
    expect(visibleUpstream(upstream, { type: "internal", actorId: "cfo" }, state).map((o) => o.id)).toContain("opt-secret");

    const scripted = {
      reactions: [
        {
          actorId: competitorId,
          observed: [],
          options: [0, 1].map((k) => ({ id: `x${k}`, actorId: competitorId, title: "t", description: "d", action: "ignore", reactionType: "ignore", likelihood: 0.5, effects: [], rationale: "r", evidence: [], confidence: "assumption", visibility: "public", reactsTo: ["opt-secret", "opt-public"], requires: ["opt-secret"] })),
        },
      ],
    };
    const res = await runAgent(comp, { game, state, input: { upstream }, wave: 1 }, createMockLlm({ script: { [comp.id]: scripted } }), agentRng(state, comp.id, 1));
    for (const o of res.output.reactions[0].options) {
      expect(o.reactsTo).toEqual(["opt-public"]);
      expect(o.requires).toBeUndefined();
    }
  });

  it("wave-2 mocks chain onto visible upstream options (requires / reactsTo)", async () => {
    const game = seedContext("thansen", "auto-retail");
    const state = seedWorld(game);
    const reg = createAgentRegistry(game, state);
    const move = priceMove(game.country.cities[0].id);
    const [c1, c2] = game.industry.competitors;
    const w0 = await runAgent(reg.agentForActor(c1.id)!, { game, state, move, input: {}, wave: 0 }, createMockLlm(), agentRng(state, `competitor:${c1.id}`, 0));
    const upstream = toReactionTreeEntries(reg.agentForActor(c1.id)!, w0.output, 0, w0.source);
    const w1 = await runAgent(reg.agentForActor(c2.id)!, { game, state, move, input: { upstream }, wave: 1 }, createMockLlm(), agentRng(state, `competitor:${c2.id}`, 1));
    const upIds = new Set(upstream.flatMap((e) => e.options.map((o) => o.id)));
    const active = w1.output.reactions[0].options.filter((o) => o.effects.length > 0);
    const hasActiveUpstream = upstream[0].options.some((o) => o.effects.length > 0 && o.visibility === "public");
    if (hasActiveUpstream) {
      expect(active.some((o) => (o.requires ?? []).every((id) => upIds.has(id)) && (o.requires ?? []).length > 0)).toBe(true);
      expect(w1.trace.reactsTo?.every((id) => upIds.has(id))).toBe(true);
    }
    expect(w1.output.reactions[0].options[0].id).toBe(`opt-r0-w1-${c2.id}-1`);
  });
});
