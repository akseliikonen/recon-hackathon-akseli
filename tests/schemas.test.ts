import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ActorAgentOutputSchema,
  AgentTraceStepSchema,
  AnalystParseSchema,
  AnalystSuggestSchema,
  BriefingSchema,
  CompanyProfileSchema,
  ConditionExprSchema,
  CountryPackSchema,
  DirectorActivationSchema,
  EffectSchema,
  EntryOptionsSchema,
  EnvironmentOutputSchema,
  EvidenceSchema,
  FutureWorldSchema,
  GameContextRefSchema,
  GameTreeSchema,
  IndustryPackSchema,
  MoveSchema,
  OutcomeSchema,
  PatternDiscoverySchema,
  ReactionTreeSchema,
  RedTeamSchema,
  ReportSchema,
  ResearchOutputSchema,
  RoundResultSchema,
  ScenarioNarrativesSchema,
  ScribeSchema,
  TrajectoryStatsSchema,
  TreeNodeSchema,
  TriggerRuleSchema,
  WorldStateSchema,
  formatZodError,
} from "../src/engine/schemas";
import * as AllSchemas from "../src/engine/schemas";
import {
  testCompany,
  testCountry,
  testFutureWorld,
  testGameTree,
  testIndustry,
  testMove,
  testReactionTree,
  testRootNode,
  testTrajectoryStats,
  testWorldState,
} from "./fixtures";

function expectValid(schema: z.ZodType, value: unknown) {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(formatZodError(r.error));
  expect(r.success).toBe(true);
}

const reactionOption = testReactionTree().waves[0].entries[0].options;

describe("data packs", () => {
  it("fixture country pack parses", () => expectValid(CountryPackSchema, testCountry));
  it("fixture industry pack parses", () => expectValid(IndustryPackSchema, testIndustry));
  it("fixture company profile parses", () => expectValid(CompanyProfileSchema, testCompany));

  it("an invalid company JSON fails with a readable message", () => {
    const bad = structuredClone(testCompany) as unknown as Record<string, any>;
    bad.financials.cash.value = "a lot";
    bad.financials.revenueAnnual.confidence = "certain";
    delete bad.identity.name;
    const r = CompanyProfileSchema.safeParse(bad);
    expect(r.success).toBe(false);
    const msg = formatZodError(r.error);
    expect(msg).toContain("financials.cash.value:");
    expect(msg).toContain("financials.revenueAnnual.confidence:");
    expect(msg).toContain("identity.name:");
    expect(msg.split("\n")).toHaveLength(3);
  });

  it("formatZodError renders array indices and falls back for non-zod errors", () => {
    const bad = structuredClone(testIndustry) as unknown as Record<string, any>;
    bad.competitors[1].stores.value = -1;
    bad.competitors[1].stores = { value: "x" };
    const r = IndustryPackSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(formatZodError(r.error)).toMatch(/^competitors\[1\]\.stores\./m);
    expect(formatZodError(new Error("boom"))).toBe("boom");
  });

  it("season calendar must have exactly 4 quarters", () => {
    const bad = structuredClone(testIndustry);
    bad.seasonCalendar.pop();
    expect(IndustryPackSchema.safeParse(bad).success).toBe(false);
  });

  it("season calendar quarters must be unique", () => {
    const bad = structuredClone(testIndustry);
    bad.seasonCalendar[3].quarter = 1;
    const r = IndustryPackSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(formatZodError(r.error)).toBe("seasonCalendar[3].quarter: Duplicate quarter 1; each of 1–4 must appear once");
  });

  it("optional operating.staffingGapPct and company.flags parse", () => {
    const s = testWorldState();
    s.company.operating.staffingGapPct = 0.2;
    s.company.flags = ["stage_gate_pending"];
    expectValid(WorldStateSchema, s);
    s.company.operating.staffingGapPct = 1.5;
    expect(WorldStateSchema.safeParse(s).success).toBe(false);
  });
});

describe("world, moves and futures", () => {
  it("World State 0 parses", () => expectValid(WorldStateSchema, testWorldState()));
  it("move parses", () => expectValid(MoveSchema, testMove()));
  it("future world parses and Outcome is the same schema", () => {
    expectValid(FutureWorldSchema, testFutureWorld());
    expect(OutcomeSchema).toBe(FutureWorldSchema);
  });
  it("reaction tree parses", () => expectValid(ReactionTreeSchema, testReactionTree()));
  it("trajectory stats parse", () => expectValid(TrajectoryStatsSchema, testTrajectoryStats()));
  it("tree node and game tree parse", () => {
    expectValid(TreeNodeSchema, testRootNode());
    expectValid(GameTreeSchema, testGameTree());
  });

  it("effects: op enum, durationRounds ≥ 1, reason required", () => {
    expectValid(EffectSchema, { path: "company.kpis.priceIndex", op: "add", value: -0.05, durationRounds: 2, reason: "promo" });
    expect(EffectSchema.safeParse({ path: "x", op: "inc", value: 1, reason: "r" }).success).toBe(false);
    expect(EffectSchema.safeParse({ path: "x", op: "add", value: 1, durationRounds: 0, reason: "r" }).success).toBe(false);
    expect(EffectSchema.safeParse({ path: "x", op: "add", value: 1 }).success).toBe(false);
  });

  it("evidence kind includes research", () => {
    expectValid(EvidenceSchema, { kind: "research", ref: "https://example.org", confidence: "estimate" });
  });

  it("future world rejects simShare outside 0..1", () => {
    expect(FutureWorldSchema.safeParse({ ...testFutureWorld(), simShare: 1.2 }).success).toBe(false);
  });
});

describe("conditions", () => {
  it("parses nested all/any/not with compare, changedBy and changedTo leaves", () => {
    expectValid(ConditionExprSchema, {
      any: [
        { path: "company.kpis.cash", op: "<", value: 0 },
        { all: [{ path: "market.priceLevelIndex", op: "<", value: -5, measure: "deltaPct" }, { not: { path: "environment.season", op: "==", value: "peak" } }] },
        { path: "actors.*.kpis.stores", changedBy: -1 },
        { path: "actors.*.posture", changedTo: "aggressive" },
      ],
    });
  });
  it("rejects unknown comparators", () => {
    expect(ConditionExprSchema.safeParse({ path: "a", op: "=~", value: 1 }).success).toBe(false);
  });

  it("formatZodError unpacks union failures to the closest branch", () => {
    const rule = {
      id: "r",
      when: { all: [{ path: "company.kpis.cash", op: "<", value: 0 }, { path: "a", op: "=~", value: 1 }] },
      create: { kind: "threat", title: "t", description: "d", suggestedLevers: [], urgency: 1 },
    };
    const r = TriggerRuleSchema.safeParse(rule);
    expect(r.success).toBe(false);
    const msg = formatZodError(r.error);
    expect(msg.split("\n")).toHaveLength(1);
    expect(msg).toMatch(/^when\.all\[1\]\.op: Invalid option/);

    const missing = formatZodError(ConditionExprSchema.safeParse({ path: "a", op: "<" }).error);
    expect(missing).toBe("value: Invalid input: expected number | string | boolean, received undefined");
  });

  it("formatZodError merges primitive union mismatches (Effect.value)", () => {
    const r = EffectSchema.safeParse({ path: "company.kpis.nps", op: "add", value: true, reason: "r" });
    expect(formatZodError(r.error)).toBe("value: Invalid input: expected number | string, received boolean");
    const nested = WorldStateSchema.safeParse({
      ...testWorldState(),
      eventLog: [{ id: "e", round: 0, wave: 0, source: "x", type: "move", title: "t", description: "d", evidence: [], timestamp: "r0", effects: [{ path: "p", op: "set", value: null, reason: "r" }] }],
    });
    expect(formatZodError(nested.error)).toBe("eventLog[0].effects[0].value: Invalid input: expected number | string, received null");
  });
});

describe("agent outputs", () => {
  it("actor agent output (2–3 options per actor)", () => {
    expectValid(ActorAgentOutputSchema, { reactions: [{ actorId: "comp-a", observed: ["entrant opened 3 stores"], options: reactionOption }] });
    expect(
      ActorAgentOutputSchema.safeParse({ reactions: [{ actorId: "comp-a", observed: [], options: reactionOption.slice(0, 1) }] }).success,
    ).toBe(false);
  });

  it("director activation", () =>
    expectValid(DirectorActivationSchema, {
      wave: 1,
      activations: [{ actorId: "comp-a", reason: "Price lever touched", priority: 1 }],
      stop: false,
      rejections: [],
      consistencyNotes: [],
    }));

  it("analyst suggest (3–5 moves) and parse (with requiredAssumptions)", () => {
    const m = testMove();
    expectValid(AnalystSuggestSchema, {
      moves: [m, { ...m, id: "m2", posture: "wait" }, { ...m, id: "m3", posture: "defend" }],
      opportunities: [],
      tradeoffs: "Speed vs cash",
    });
    expect(AnalystSuggestSchema.safeParse({ moves: [m], opportunities: [], tradeoffs: "" }).success).toBe(false);
    expectValid(AnalystParseSchema, {
      move: { ...m, source: "player_custom" },
      interpretation: "I understood this as: open 3 stores in Alpha City",
      warnings: [],
      requiredAssumptions: [
        { id: "ra-1", text: "Financing of 5M is secured", value: 5_000_000, confidence: "assumption", provenance: "assumption", owner: "analyst", editable: true },
      ],
      unmapped: [],
    });
  });

  it("pattern discovery, scenario narratives, red team, scribe, briefing, research, environment", () => {
    expectValid(PatternDiscoverySchema, {
      mechanisms: [
        { id: "m-price", title: "Price match spiral", chain: ["entrant at par", "leader matches", "margin falls"], frequency: 0.4, affectedKpis: ["grossMarginPct"], evidence: [] },
      ],
      divergenceFactors: ["leader response"],
    });
    expectValid(ScenarioNarrativesSchema, { worlds: [{ worldId: "w-baseline", title: "T", narrative: "N", newOpportunityHints: [] }] });
    expectValid(RedTeamSchema, {
      critiques: [{ worldId: "w-baseline", issue: "Too optimistic on trial", severity: 2 }],
      blindSpots: [],
      optimismFlags: [],
      criticalRisk: { title: "Price war", narrative: "N", chain: ["a", "b"], triggers: [], kpisAtRisk: ["cash"], preventiveActions: [] },
    });
    const s = testWorldState();
    expectValid(ScribeSchema, {
      summary: "Round 1",
      digest: { round: 1, quarterLabel: "Q2 2027", moveTitle: "Pilot", worldTitle: "Baseline", summary: "S", keyEvents: [], kpis: { cash: 1 } },
      actorMemos: { "comp-a": "Watching the entrant" },
      tripwires: s.tripwires,
    });
    expectValid(BriefingSchema, {
      headline: "Entering Testland",
      narrative: "N",
      sections: [{ id: "market", title: "Market", bullets: ["2bn"] }],
      keyUncertainties: [],
      companyFit: { strengths: [], constraints: [] },
    });
    expectValid(ResearchOutputSchema, { needed: false, queries: [], findings: [] });
    expectValid(EnvironmentOutputSchema, { macroDrift: [], emergentSurprises: [] });
    expectValid(AgentTraceStepSchema, {
      id: "tr-1",
      agentId: "competitor",
      wave: 1,
      phase: "ACTORS_REACT",
      startedAt: 0,
      summary: "Alpha Mart: 2 options",
      effectsCount: 1,
      mode: "mock",
    });
  });
});

describe("api shapes", () => {
  it("game context ref needs a company id or JSON", () => {
    expectValid(GameContextRefSchema, { companyId: "acme-retail", countryCode: "XA", industryId: "general-retail" });
    expectValid(GameContextRefSchema, { companyJson: testCompany, countryCode: "XA", industryId: "general-retail" });
    const r = GameContextRefSchema.safeParse({ countryCode: "XA", industryId: "general-retail" });
    expect(r.success).toBe(false);
    expect(formatZodError(r.error)).toContain("Either companyId or companyJson is required");
  });

  it("entry options, round result, report", () => {
    expectValid(EntryOptionsSchema, {
      decisions: [
        {
          id: "entry_mode",
          label: "Entry mode",
          description: "How to enter",
          required: true,
          allowCustom: true,
          multi: false,
          options: [{ id: "greenfield", label: "Greenfield", description: "Own stores", actions: [] }],
        },
      ],
      defaults: [],
    });
    expectValid(RoundResultSchema, {
      worlds: [testFutureWorld()],
      mechanisms: [],
      trajectoryStats: testTrajectoryStats(),
      reactionTree: testReactionTree(),
      agentTrace: [],
      warnings: [],
    });
    expectValid(ReportSchema, {
      compare: { paths: [], ranking: [], whatChanged: [] },
      memo: {
        plans: [],
        contingencies: [],
        decisionPoints: [],
        risks: [],
        signalsToWatch: [],
        assumptionRegister: [],
        conditionalStrategy: "Proceed with A. If X emerges, switch to B.",
      },
      markdown: "# Memo",
    });
  });
});

describe("honesty rule (U4) and JSON Schema export", () => {
  it("no schema has a field named probability/pathProbability; all export to JSON Schema", () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const [name, schema] of Object.entries(AllSchemas)) {
      if (!(schema instanceof z.ZodType)) continue;
      checked++;
      expect(name.endsWith("Schema")).toBe(true);
      const json = JSON.stringify(z.toJSONSchema(schema, { io: "input" }));
      if (/"(probability|pathProbability)"\s*:/i.test(json)) offenders.push(name);
    }
    expect(offenders).toEqual([]);
    expect(checked).toBeGreaterThan(80);
  });
});
