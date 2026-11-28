import { describe, expect, it } from "vitest";
import {
  agentRng,
  createAgentRegistry,
  emergentToCandidates,
  MAX_EMERGENT_LIKELIHOOD,
  runAgent,
  screenOption,
  screenReactionEntries,
  toProposal,
} from "../../src/engine/agents";
import { createMockLlm } from "../../src/engine/llm/mock";
import type { ReactionOption } from "../../src/engine/types";
import { priceMove, seedContext, seedWorld } from "./helpers";

const game = seedContext("thansen", "auto-retail");
const state = seedWorld(game);
const reg = createAgentRegistry(game, state);

describe("Environment & Surprise", () => {
  it("mock drift only touches environment.macro.*; emergent surprises are modest and in scope", async () => {
    const res = await runAgent(reg.environment, { game, state, input: {} }, createMockLlm(), agentRng(state, "environment"));
    for (const e of res.output.macroDrift) expect(e.path.startsWith("environment.macro.")).toBe(true);
    for (const s of res.output.emergentSurprises) expect(s.likelihood).toBeLessThanOrEqual(MAX_EMERGENT_LIKELIHOOD);
    expect(res.warnings).toEqual([]);
    const cands = emergentToCandidates(res.output);
    expect(cands.every((c) => c.source === "emergent")).toBe(true);
  });

  it("live output: out-of-scope drift and effects are dropped, pack-list ids rejected, likelihood capped", async () => {
    const listId = game.industry.surprises[0].id;
    const live = {
      macroDrift: [
        { path: "environment.macro.interestRatePct", op: "add", value: 0.25, reason: "ok" },
        { path: "company.kpis.cash", op: "add", value: -1e6, reason: "nope" },
        { path: "market.priceLevelIndex", op: "mul", value: 0.9, reason: "not macro" },
      ],
      emergentSurprises: [
        { id: listId, title: "dup", description: "d", category: "macro", likelihood: 0.2, effects: [], rationale: "r", evidence: [] },
        { id: "boom", title: "Competitor goes bust", description: "d", category: "competitor", likelihood: 0.9, effects: [{ path: "actors.motonet.posture", op: "set", value: "passive", reason: "bust" }, { path: "company.operating.marketingQ", op: "add", value: 1, reason: "company-only" }], rationale: "r", evidence: [] },
      ],
    };
    const res = await runAgent(reg.environment, { game, state, input: {} }, createMockLlm({ script: { environment: live } }), agentRng(state, "environment"));
    expect(res.output.macroDrift.map((e) => e.path)).toEqual(["environment.macro.interestRatePct"]);
    expect(res.output.emergentSurprises).toHaveLength(1);
    const s = res.output.emergentSurprises[0];
    expect(s.likelihood).toBe(MAX_EMERGENT_LIKELIHOOD);
    expect(s.effects.map((e) => e.path)).toEqual(["actors.motonet.posture"]);
    expect(s.id).toMatch(/^emg-r0-/);
  });
});

describe("Scribe", () => {
  it("digest KPIs and tripwire status come from code, not the LLM", async () => {
    const s = structuredClone(state);
    s.tripwires = [{ id: "tw", signal: "price", source: "checks", threshold: "< 1.01", frequency: "monthly", revisitDecision: "pricing", status: "ok", condition: { path: "company.kpis.priceIndex", op: "<", value: 1.01 } }];
    const live = {
      summary: "s",
      digest: { round: 99, quarterLabel: "Q9 2099", moveTitle: "m", worldTitle: "w", summary: "s", keyEvents: [], kpis: { cash: 1e12 } },
      actorMemos: { cfo: "remember", ghost: "x" },
      tripwires: s.tripwires,
    };
    const res = await runAgent(reg.scribe, { game, state: s, input: {} }, createMockLlm({ script: { scribe: live } }), agentRng(s, "scribe"));
    expect(res.output.digest.round).toBe(0);
    expect(res.output.digest.kpis.cash).toBe(s.company.kpis.cash);
    expect(res.output.tripwires[0].status).toBe("tripped");
    expect(Object.keys(res.output.actorMemos)).toEqual(["cfo"]);
  });

  it("mock memos record only the actor's own action and public actions of others", async () => {
    const [c1, c2] = game.industry.competitors;
    const world = {
      id: "w1",
      title: "Baseline",
      reactions: [
        { actorId: c1.id, actorName: c1.name, wave: 0, optionId: "o1", action: "price_match", reactionType: "price_match", title: `${c1.name}: Match prices`, description: "", effects: [], rationale: "", evidence: [], visibility: "public" as const },
        { actorId: c2.id, actorName: c2.name, wave: 0, optionId: "o2", action: "supplier_exclusivity", reactionType: "supplier_exclusivity", title: `${c2.name}: Supplier exclusivity`, description: "", effects: [], rationale: "", evidence: [], visibility: "private" as const },
      ],
    };
    const res = await runAgent(reg.scribe, { game, state, input: { world } }, createMockLlm(), agentRng(state, "scribe"));
    expect(res.output.actorMemos[c1.id]).not.toContain("Supplier exclusivity");
    expect(res.output.actorMemos[c2.id]).toContain("Match prices");
    expect(res.output.digest.worldTitle).toBe("Baseline");
  });
});

describe("Red Team", () => {
  const worlds = [
    { worldId: "w-a", kind: "baseline" as const, simShare: 0.6, plausibility: "high" as const, reactions: [], kpiDelta: { ebitQ: 100, cash: 100, revenueQ: 1000 } },
    { worldId: "w-b", kind: "other" as const, simShare: 0.2, plausibility: "medium" as const, reactions: [{ actorId: "motonet", actorName: "M", title: "M: Undercut on price", action: "undercut" }], kpiDelta: { ebitQ: -500, cash: -2000, revenueQ: -100 } },
  ];
  it("mock picks the most harmful world as Critical Risk candidate and flags optimism", async () => {
    const res = await runAgent(reg.redTeam, { game, state, input: { worlds } }, createMockLlm(), agentRng(state, "red_team"));
    expect(res.output.criticalRisk.candidateWorldId).toBe("w-b");
    expect(res.output.criticalRisk.kpisAtRisk).toEqual(expect.arrayContaining(["cash", "ebitQ"]));
    expect(res.output.optimismFlags.length).toBe(1);
    expect(res.output.critiques.some((c) => c.worldId === "w-a")).toBe(true);
    expect(res.output.criticalRisk.preventiveActions.length).toBeGreaterThan(0);
  });
  it("a live candidate world that is not among the selected worlds is removed", async () => {
    const live = { critiques: [{ worldId: "zzz", issue: "x", severity: 1 }], blindSpots: [], optimismFlags: [], criticalRisk: { candidateWorldId: "zzz", title: "t", narrative: "n", chain: ["a"], triggers: [], kpisAtRisk: [], preventiveActions: [] } };
    const res = await runAgent(reg.redTeam, { game, state, input: { worlds } }, createMockLlm({ script: { red_team: live } }), agentRng(state, "red_team"));
    expect(res.output.criticalRisk.candidateWorldId).toBeUndefined();
    expect(res.output.critiques).toEqual([]);
  });
});

describe("Briefing & Research", () => {
  it("briefing mock is built from the packs; research mock cites analogies", async () => {
    const b = await runAgent(reg.briefing, { game, state, input: undefined }, createMockLlm(), agentRng(state, "briefing"));
    expect(b.output.headline).toContain(game.country.name);
    expect(b.output.sections.find((s) => s.id === "competitors")!.bullets.length).toBeGreaterThan(0);
    const r = await runAgent(reg.research, { game, state, input: { move: priceMove(game.country.cities[0].id) } }, createMockLlm(), agentRng(state, "briefing.research"));
    for (const f of r.output.findings) expect(f.evidence[0].kind).toBe("analogy");
  });
});

describe("Proposal helper + Director numbers-win screen", () => {
  const cfoOption = (amount: number): ReactionOption => ({
    id: "opt-cfo-1",
    actorId: "cfo",
    title: "Emergency programme",
    description: "",
    action: "custom",
    reactionType: "internal_gate",
    likelihood: 0.5,
    effects: [
      { path: "company.operating.extraCostsQ", op: "add", value: amount, durationRounds: 2, reason: "programme" },
      { path: "company.flags", op: "push", value: "stage_gate_pending", reason: "gate" },
    ],
    rationale: "",
    evidence: [],
    confidence: "assumption",
    visibility: "private",
  });

  it("toProposal carries source, actorId and actorType and turns company-side cost increases into spend", () => {
    const p = toProposal(state, cfoOption(100_000), { source: "cfo", scope: ["company.*"] });
    expect(p).toMatchObject({ actorId: "cfo", actorType: "internal", source: "cfo" });
    expect(p.spend).toEqual([{ id: "spend-opt-cfo-1-0", amount: 200_000, purpose: "Emergency programme", kind: "opex" }]);
  });

  it("external charges are not company spend", () => {
    const partner = game.industry.partnerTypes[0].id;
    const p = toProposal(state, { ...cfoOption(100_000), actorId: partner }, { source: "channel_partners" });
    expect(p.spend).toBeUndefined();
    expect(p.actorType).toBe("partner");
  });

  it("screenOption drops an unaffordable company-side cost and keeps the rest", () => {
    const s = screenOption(state, cfoOption(1e12), game, { source: "cfo" });
    expect(s.option.effects.map((e) => e.path)).toEqual(["company.flags"]);
    expect(s.violations.some((v) => v.rule === "capital")).toBe(true);
    const ok = screenOption(state, cfoOption(10_000), game, { source: "cfo" });
    expect(ok.option.effects).toHaveLength(2);
  });

  it("screenReactionEntries rejects options with nothing consistent left", () => {
    const opt = { ...cfoOption(1e12), effects: [cfoOption(1e12).effects[0]] };
    const r = screenReactionEntries(state, [{ actorId: "cfo", agentId: "cfo", group: "blue_internal", wave: 0, options: [opt], source: "mock" }], game);
    expect(r.rejections).toEqual([expect.objectContaining({ actorId: "cfo", optionId: "opt-cfo-1" })]);
    expect(r.entries[0].options[0].effects).toEqual([]);
  });
});

describe("People agent: incentive-driven sales behaviour (U3)", () => {
  it("push_volume_discounts effects survive the People scope", async () => {
    const agent = reg.agentForActor("sales-lead")!;
    const res = await runAgent(agent, { game, state, input: { actorIds: ["sales-lead"] } }, createMockLlm({ script: { people: {
      reactions: [{ actorId: "sales-lead", observed: [], options: [
        { id: "a", actorId: "sales-lead", title: "Discounts", description: "", action: "push_volume_discounts", reactionType: "internal_sales", likelihood: 0.6, effects: [{ path: "company.kpis.priceIndex", op: "mul", value: 0.97, reason: "bonus" }, { path: "company.operating.demandMult", op: "mul", value: 1.04, durationRounds: 2, reason: "volume" }], rationale: "bonus", evidence: [], confidence: "assumption", visibility: "private" },
        { id: "b", actorId: "sales-lead", title: "Hold", description: "", action: "ignore", reactionType: "ignore", likelihood: 0.4, effects: [], rationale: "", evidence: [], confidence: "assumption", visibility: "public" },
      ] }],
    } } }), agentRng(state, "people"));
    expect(res.output.reactions[0].options[0].effects.map((e) => e.path)).toEqual(["company.kpis.priceIndex", "company.operating.demandMult"]);
    expect(res.warnings).toEqual([]);
  });
});
