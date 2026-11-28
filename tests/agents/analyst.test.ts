import { describe, expect, it } from "vitest";
import { agentRng, createAgentRegistry, parseMoveText, runAgent } from "../../src/engine/agents";
import { createMockLlm } from "../../src/engine/llm/mock";
import { findLeverAction } from "../../src/engine/model/levers";
import { seedContext, seedWorld } from "./helpers";

const game = seedContext("thansen", "auto-retail");
const state = seedWorld(game);
const reg = createAgentRegistry(game, state);
const big = [...game.country.cities].sort((a, b) => b.population.value - a.population.value);

describe("Strategy Analyst: free-text parse (mock = keyword/lever parser)", () => {
  it("maps a fully specified decision without required assumptions", () => {
    const city = big[1];
    const p = parseMoveText(`Open 3 stores in ${city.name} and launch online`, game, state);
    expect(p.move.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lever: "capacity", action: "open_stores", params: { n: 3, city: city.id } }),
        expect.objectContaining({ lever: "channel", action: "enable_channel", params: { channel: "ecommerce" } }),
      ]),
    );
    expect(p.requiredAssumptions).toEqual([]);
    expect(p.move.posture).toBe("attack");
    expect(p.interpretation).toMatch(/^I understood this as: /);
  });

  it("lists required assumptions for missing details instead of inventing them silently (U2)", () => {
    const p = parseMoveText("Open stores and raise capital", game, state);
    const texts = p.requiredAssumptions.map((a) => a.text).join(" | ");
    expect(texts).toMatch(/Number of stores/);
    expect(texts).toMatch(/City not stated/);
    expect(texts).toMatch(/Financing amount/);
    for (const a of p.requiredAssumptions) {
      expect(a).toMatchObject({ confidence: "assumption", provenance: "assumption", editable: true, owner: "analyst" });
    }
    const open = p.move.actions.find((a) => a.action === "open_stores")!;
    expect(open.params).toEqual({ n: 2, city: big[0].id });
    expect(p.move.assumptions).toEqual(p.requiredAssumptions);
  });

  it("uses pack vocabulary: entry modes, positioning presets, money, percentages, conditions", () => {
    const mode = game.industry.entryModes[game.industry.entryModes.length - 1];
    const pos = game.industry.positioningPresets[0];
    const p = parseMoveText(`Go ${mode.label} as ${pos.label}, cut prices by 4% and run a 250k campaign if the leader does not react`, game, state);
    const by = (a: string) => p.move.actions.find((x) => x.action === a);
    expect(by("set_entry_mode")?.params).toEqual({ entryMode: mode.id });
    expect(by("set_positioning")?.params).toEqual({ positioning: pos.id });
    expect(by("price_cut")?.params).toEqual({ pct: 4 });
    expect(by("campaign")?.params).toEqual({ amount: 250_000, rounds: 1 });
    expect(p.move.actions.every((a) => a.timing === "conditional")).toBe(true);
    expect(p.warnings.join(" ")).toMatch(/Conditional timing/);
  });

  it("unrecognised text → keep_plan with the text in unmapped and a warning", () => {
    const p = parseMoveText("Consult the stars about it", game, state);
    expect(p.move.actions.map((a) => a.action)).toEqual(["keep_plan"]);
    expect(p.unmapped).toEqual(["Consult the stars about it"]);
    expect(p.warnings.length).toBeGreaterThan(0);
  });

  it("every parsed action exists in the lever catalogue; ids are deterministic", () => {
    const texts = ["Acquire a local chain", "Hire a country manager and train staff", "Pause openings and cut marketing by 30%", "Delay by 2 quarters", "Add click and collect and a supplier deal", "Exit the market"];
    for (const t of texts) {
      const p = parseMoveText(t, game, state);
      for (const a of p.move.actions) expect(findLeverAction(a.lever, a.action), `${t}: ${a.action}`).toBeDefined();
      expect(parseMoveText(t, game, state)).toEqual(p);
    }
  });

  it("live parse with unknown lever actions is cleaned; with none valid it falls back to the parser", async () => {
    const live = {
      move: { id: "x", title: "t", posture: "attack", actions: [{ lever: "price", action: "teleport_prices", params: {}, timing: "now" }], rationale: "r", source: "analyst" },
      interpretation: "I understood this as: magic",
      warnings: [],
      requiredAssumptions: [],
      unmapped: [],
    };
    const res = await runAgent(reg.analyst.parse, { game, state, input: { text: "Open 2 stores" } }, createMockLlm({ script: { "analyst.parse": live } }), agentRng(state, "analyst.parse"));
    expect(res.output.move.actions.map((a) => a.action)).toEqual(["open_stores"]);
    expect(res.warnings.join(" ")).toMatch(/teleport_prices/);
  });
});

describe("Strategy Analyst: suggestions", () => {
  it("mock proposes 3–5 moves across ≥ 3 postures, all with catalogue actions", async () => {
    const res = await runAgent(reg.analyst.suggest, { game, state, input: {} }, createMockLlm(), agentRng(state, "analyst.suggest"));
    const moves = res.output.moves;
    expect(moves.length).toBeGreaterThanOrEqual(3);
    expect(moves.length).toBeLessThanOrEqual(5);
    expect(new Set(moves.map((m) => m.posture)).size).toBeGreaterThanOrEqual(3);
    for (const m of moves) for (const a of m.actions) expect(findLeverAction(a.lever, a.action)).toBeDefined();
    expect(new Set(moves.map((m) => m.id)).size).toBe(moves.length);
  });

  it("live suggestions lacking posture diversity are topped up from the mock", async () => {
    const mv = (i: number) => ({ id: `m${i}`, title: `Attack ${i}`, posture: "attack", actions: [{ lever: "price", action: "price_cut", params: { pct: 3 }, timing: "now" }], rationale: "r", source: "analyst" });
    const live = { moves: [mv(1), mv(2), mv(3)], opportunities: [], tradeoffs: "t" };
    const res = await runAgent(reg.analyst.suggest, { game, state, input: {} }, createMockLlm({ script: { "analyst.suggest": live } }), agentRng(state, "analyst.suggest"));
    expect(new Set(res.output.moves.map((m) => m.posture)).size).toBeGreaterThanOrEqual(3);
    expect(res.output.moves.length).toBeLessThanOrEqual(5);
  });
});
