import { describe, expect, it } from "vitest";
import { ActorAgentOutputSchema } from "../../src/engine/schemas";
import { agentRng, createAgentRegistry, competitorAgentId, runAgent, schemaText } from "../../src/engine/agents";
import { createMockLlm } from "../../src/engine/llm/mock";
import { actorBase, fact, testContext, testWorldState } from "../fixtures";
import { SEED_PACKS, seedContext, seedWorld } from "./helpers";

describe("agent registry", () => {
  it.each(SEED_PACKS)("creates exactly one competitor agent per pack competitor ($companyId / $industryId)", ({ companyId, industryId }) => {
    const ctx = seedContext(companyId, industryId);
    const reg = createAgentRegistry(ctx);
    expect(reg.competitorAgents.map((a) => a.id).sort()).toEqual(ctx.industry.competitors.map((c) => competitorAgentId(c.id)).sort());
    for (const c of ctx.industry.competitors) {
      const agent = reg.agentForActor(c.id)!;
      expect(agent.role).toBe("competitor");
      expect(agent.actorIds).toEqual([c.id]);
      expect(agent.group).toBe("red");
    }
    expect(reg.warnings).toEqual([]);
  });

  it.each(SEED_PACKS)("assigns every pack stakeholder to an agent ($companyId)", ({ companyId, industryId }) => {
    const ctx = seedContext(companyId, industryId);
    const reg = createAgentRegistry(ctx);
    const actors = [...ctx.industry.customerSegments, ...ctx.industry.partnerTypes, ...ctx.industry.otherActors, ...ctx.country.stakeholders, ...ctx.company.stakeholders];
    for (const a of actors) expect(reg.agentForActor(a.id), a.id).toBeDefined();
    for (const s of ctx.company.stakeholders) expect(reg.agentForActor(s.id)!.group).toBe("blue_internal");
    for (const c of ctx.industry.customerSegments) expect(reg.agentForActor(c.id)!.id).toBe("customer_demand");
    for (const p of ctx.industry.partnerTypes) expect(reg.agentForActor(p.id)!.id).toBe("channel_partners");
  });

  it("covers all 13 roles", () => {
    const reg = createAgentRegistry(seedContext("thansen", "auto-retail"));
    const roles = new Set(reg.all().map((a) => a.role));
    expect([...roles].sort()).toEqual(
      ["analyst", "briefing", "cfo", "channel_partners", "competitor", "customer_demand", "director", "environment", "operations", "people", "red_team", "regulator_public", "scribe"].sort(),
    );
  });

  it("adding a competitor is adding data: a new pack competitor gets its own agent", () => {
    const ctx = testContext();
    ctx.industry.competitors.push({
      ...actorBase("comp-new", "Newcomer Depot", "competitor", "red", "public", ["price_match", "ignore"]),
      type: "competitor",
      revenueAnnual: fact(10_000_000),
      stores: fact(3),
      marketSharePct: fact(1),
      priceIndex: fact(0.95),
      positioning: fact("discount"),
      aggressiveness: fact(0.5),
      overlap: fact(0.5),
    });
    const reg = createAgentRegistry(ctx);
    expect(reg.agentForActor("comp-new")?.id).toBe("competitor:comp-new");
    expect(reg.competitorAgents).toHaveLength(3);
  });

  it("groupByAgent batches activated actors into one call per agent", () => {
    const ctx = seedContext("thansen", "auto-retail");
    const reg = createAgentRegistry(ctx);
    const segs = ctx.industry.customerSegments.map((s) => s.id);
    const groups = reg.groupByAgent([segs[0], ctx.industry.competitors[0].id, segs[1], "hr", "sales-lead", "unknown-actor"]);
    expect(groups.map((g) => [g.agent.id, g.actorIds])).toEqual([
      ["customer_demand", [segs[0], segs[1]]],
      [competitorAgentId(ctx.industry.competitors[0].id), [ctx.industry.competitors[0].id]],
      ["people", ["hr", "sales-lead"]],
    ]);
  });

  it("agentForActor is prototype-safe", () => {
    const reg = createAgentRegistry(testContext());
    expect(reg.agentForActor("constructor")).toBeUndefined();
    expect(reg.agentForActor("__proto__")).toBeUndefined();
  });

  it.each(SEED_PACKS)("every agent builds a prompt and produces a schema-valid mock output ($companyId)", async ({ companyId, industryId }) => {
    const ctx = seedContext(companyId, industryId);
    const state = seedWorld(ctx);
    const reg = createAgentRegistry(ctx, state);
    const llm = createMockLlm();
    const inputs: Record<string, unknown> = {
      "director.patterns": { candidates: [{ id: "m1", title: "mech-1", chain: ["price match", "margin falls"], frequency: 0.4, affectedKpis: ["ebitQ"], evidence: [] }] },
      "director.narratives": { worlds: [{ worldId: "w1", kind: "baseline", simShare: 0.5, plausibility: "high", reactions: [] }] },
      red_team: { worlds: [{ worldId: "w1", kind: "baseline", simShare: 0.5, plausibility: "high", reactions: [] }] },
      scribe: {},
      "analyst.parse": { text: "Open 2 stores and launch online" },
    };
    for (const def of reg.all()) {
      const input = inputs[def.id] ?? {};
      const prompt = def.buildPrompt({ game: ctx, state, input });
      expect(prompt.system.length, def.id).toBeGreaterThan(100);
      expect(prompt.system).not.toContain("schema unavailable");
      const res = await runAgent(def, { game: ctx, state, input }, llm, agentRng(state, def.id));
      expect(def.outputSchema.safeParse(res.output).success, def.id).toBe(true);
      expect(res.mode).toBe("mock");
      expect(res.trace.agentId).toBe(def.id);
    }
  });

  it("actor agents on the fixture world return 2–3 options per actor with rough likelihoods", async () => {
    const ctx = testContext();
    const state = testWorldState();
    const reg = createAgentRegistry(ctx, state);
    for (const agent of reg.actorAgents) {
      const res = await runAgent(agent, { game: ctx, state, input: {} }, createMockLlm(), agentRng(state, agent.id));
      expect(ActorAgentOutputSchema.safeParse(res.output).success).toBe(true);
      for (const r of res.output.reactions) {
        expect(r.options.length).toBeGreaterThanOrEqual(2);
        expect(r.options.length).toBeLessThanOrEqual(3);
        const sum = r.options.reduce((s, o) => s + o.likelihood, 0);
        expect(sum).toBeGreaterThan(0.9);
        expect(sum).toBeLessThan(1.1);
      }
    }
  });

  it("schemaText renders every output schema (incl. recursive conditions)", () => {
    const reg = createAgentRegistry(testContext());
    for (const def of reg.all()) expect(schemaText(def.outputSchema)).toMatch(/^\{/);
  });
});
