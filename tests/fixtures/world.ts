import type {
  ActorState,
  FutureWorld,
  GameTree,
  Move,
  ReactionTree,
  TrajectoryStats,
  TreeNode,
  WorldState,
} from "../../src/engine/types";

function actor(id: string, name: string, type: ActorState["type"], group: ActorState["group"], visibility: ActorState["visibility"], kpis: Record<string, number> = {}): ActorState {
  return { id, name, type, group, visibility, posture: "watchful", resources: { cash: 5_000_000 }, kpis, memo: "", lastActions: [] };
}

/** Minimal but complete World State 0 for Acme Retail entering Testland (hand-built, not via the engine). */
export function testWorldState(): WorldState {
  return {
    meta: {
      gameId: "game-test",
      round: 0,
      quarterLabel: "Q1 2027",
      phase: "BRIEFING",
      seed: 42,
      strategicQuestion: "How should Acme Retail enter Testland?",
      companyId: "acme-retail",
      countryCode: "XA",
      industryId: "general-retail",
      startYear: 2027,
      startQuarter: 1,
    },
    company: {
      kpis: {
        storesOpen: 0,
        storesPipeline: 0,
        revenueQ: 0,
        onlineRevenueQ: 0,
        b2bRevenueQ: 0,
        grossMarginPct: 40,
        opexQ: 0,
        ebitQ: 0,
        cash: 15_000_000,
        capexThisQ: 0,
        capexCommitted: 0,
        marketSharePct: 0,
        awareness: 0.05,
        priceIndex: 1,
        staff: 0,
        nps: 20,
        homeMarketStrain: 0.4,
      },
      homeKpis: { revenueQ: 75_000_000, ebitQ: 4_500_000, rolloutPace: 1, strainPenaltyPct: 0 },
      operating: {
        marketingQ: 0,
        financingQ: 0,
        acquisitionsQ: 0,
        extraCostsQ: 0,
        demandMult: 1,
        costMult: 1,
        wageMult: 1,
        termsSqueezePct: 0,
        privateLabelPct: 0,
        serviceLevel: 1,
        logisticsCapacityStores: 12,
        managementLoad: 0,
      },
      footprint: [],
      pipeline: [],
      strategy: { entryMode: "greenfield", positioning: "at_par", channels: ["stores"], activeMoves: [] },
      commitments: [],
      assumptions: [
        {
          id: "as-supply",
          text: "Served from the home DC",
          confidence: "placeholder",
          provenance: "assumption",
          owner: "player",
          editable: true,
          category: "supply_chain",
        },
      ],
    },
    market: {
      sizeQ: 500_000_000,
      growthPctYoY: 2,
      priceLevelIndex: 1,
      seasonFactor: 0.85,
      shares: { "comp-a": 35, "comp-b": 20, "acme-retail": 0, others: 45 },
    },
    actors: {
      "comp-a": actor("comp-a", "Alpha Mart", "competitor", "red", "public", { stores: 80, priceIndex: 1, aggressiveness: 0.6, overlap: 0.7 }),
      "comp-b": actor("comp-b", "Budget Box", "competitor", "red", "public", { stores: 50, priceIndex: 0.92, aggressiveness: 0.4, overlap: 0.5 }),
      "seg-value": actor("seg-value", "Value shoppers", "customer", "green", "public"),
      landlords: actor("landlords", "Shopping-centre landlords", "partner", "green", "counterparty"),
      cfo: actor("cfo", "CFO", "internal", "blue_internal", "internal"),
    },
    environment: {
      macro: { consumerConfidence: 0, interestRatePct: 2.5, inflationPct: 2, fxVsHome: 1 },
      regulatory: { flags: [] },
      season: "low",
      media: { sentiment: 0, topStories: [] },
    },
    opportunities: [],
    tripwires: [
      {
        id: "tw-price",
        signal: "Leader's price index",
        source: "Store price checks",
        threshold: "below 0.92",
        frequency: "monthly",
        revisitDecision: "Positioning & pricing",
        status: "ok",
        condition: { path: "actors.comp-a.kpis.priceIndex", op: "<", value: 0.92 },
      },
    ],
    eventLog: [],
    memory: { summary: "", lastRounds: [] },
    causalTimeline: [],
    mechanisms: [],
    nextActions: [],
    temporaryEffects: [],
  };
}

export function testMove(): Move {
  return {
    id: "move-pilot",
    title: "Pilot: 3 stores in Alpha City",
    posture: "attack",
    actions: [
      { lever: "capacity", action: "open_stores", params: { n: 3, city: "alpha-city" }, timing: "now" },
      { lever: "marketing", action: "set_spend", params: { marketingQ: 300_000 }, timing: "now" },
    ],
    rationale: "Test demand before committing to a rollout",
    source: "player_custom",
  };
}

export function testFutureWorld(): FutureWorld {
  return {
    id: "w-baseline",
    kind: "baseline",
    title: "Leader matches prices",
    narrative: "The leader matches prices in overlapping categories; trial is slow.",
    simShare: 0.42,
    plausibility: "high",
    estimatedLikelihood: 0.4,
    trajectoryIds: ["t-0", "t-3"],
    effects: [{ path: "actors.comp-a.kpis.priceIndex", op: "mul", value: 0.95, reason: "Price match" }],
    reactions: [
      {
        actorId: "comp-a",
        actorName: "Alpha Mart",
        wave: 1,
        optionId: "comp-a-o1",
        action: "price_match",
        reactionType: "price_match",
        title: "Match prices",
        description: "Matches prices in overlapping categories",
        effects: [{ path: "actors.comp-a.kpis.priceIndex", op: "mul", value: 0.95, reason: "Price match" }],
        rationale: "Leader defends share",
        evidence: [{ kind: "analogy", ref: "entrant-x", confidence: "assumption" }],
        visibility: "public",
      },
    ],
    causalTimeline: [
      {
        id: "cs-1",
        order: 0,
        round: 1,
        wave: 1,
        actorId: "comp-a",
        action: "Match prices",
        why: "Entrant priced at par in its core categories",
        changed: ["Alpha Mart price index -5%"],
        eventIds: [],
        evidence: [{ kind: "analogy", ref: "entrant-x", confidence: "assumption" }],
      },
    ],
    mechanismIds: ["m-price"],
    kpiPreview: { revenueQ: 1_000_000, cash: 10_000_000 },
    distribution: [{ kpi: "revenueQ", bands: [{ label: "< 1M", share: 0.4, max: 1_000_000 }, { label: "≥ 1M", share: 0.6, min: 1_000_000 }] }],
    rationale: [{ kind: "data", ref: "br-price-match", confidence: "placeholder" }],
    newOpportunityHints: ["Differentiate on service"],
    isCriticalRisk: false,
    scores: { plausibility: 1, impact: 0.4, novelty: 0.2, diversity: 0.5, actionability: 0.6, total: 0.63 },
  };
}

export function testReactionTree(): ReactionTree {
  return {
    id: "rt-1",
    nodeId: "n-root",
    moveId: "move-pilot",
    seed: 42,
    waves: [
      {
        wave: 1,
        entries: [
          {
            actorId: "comp-a",
            agentId: "competitor",
            group: "red",
            wave: 1,
            source: "mock",
            options: [
              {
                id: "comp-a-o1",
                actorId: "comp-a",
                title: "Match prices",
                description: "Match in overlapping categories",
                action: "price_match",
                reactionType: "price_match",
                likelihood: 0.6,
                effects: [{ path: "actors.comp-a.kpis.priceIndex", op: "mul", value: 0.95, reason: "Price match" }],
                rationale: "Base rate 0.6",
                evidence: [{ kind: "data", ref: "br-price-match", confidence: "placeholder" }],
                confidence: "assumption",
                visibility: "public",
              },
              {
                id: "comp-a-o2",
                actorId: "comp-a",
                title: "Ignore",
                description: "No visible reaction",
                action: "ignore",
                reactionType: "ignore",
                likelihood: 0.4,
                effects: [],
                rationale: "Pilot is small",
                evidence: [],
                confidence: "assumption",
                visibility: "public",
              },
            ],
          },
        ],
      },
    ],
    surprises: [
      { id: "s-supply", title: "Supplier delivery delay", description: "Delay", category: "supply", likelihood: 0.08, effects: [], source: "list", surpriseId: "supply-delay" },
    ],
    macroDrift: [],
    createdAt: "round-1",
  };
}

export function testTrajectoryStats(): TrajectoryStats {
  return {
    n: 300,
    kept: 25,
    beamWidth: 5,
    depth: 4,
    seed: 42,
    clusters: 4,
    kpis: [{ kpi: "revenueQ", mean: 1_000_000, p5: 600_000, p50: 1_000_000, p95: 1_400_000, min: 500_000, max: 1_600_000 }],
    distribution: [{ kpi: "cash", bands: [{ label: "negative", share: 0.1, max: 0 }] }],
    optionFrequencies: [{ actorId: "comp-a", optionId: "comp-a-o1", share: 0.6 }],
    surpriseFrequencies: [{ surpriseId: "supply-delay", share: 0.08 }],
  };
}

export function testRootNode(): TreeNode {
  return {
    id: "n-root",
    parentId: null,
    round: 0,
    kind: "root",
    state: testWorldState(),
    pathPlausibility: 1,
    createdAt: "round-0",
    childIds: [],
  };
}

export function testGameTree(): GameTree {
  const root = testRootNode();
  return { gameId: "game-test", nodes: { [root.id]: root }, rootId: root.id, currentId: root.id };
}
