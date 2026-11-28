// Hand-built game tree on the Thansen seed pack: a root, two decision branches, 3 levels, with
// baseline, critical-risk and discovery worlds. No orchestrator involved.
import { bundle } from "../../data/bundle";
import { createFileProviders, resolveContext } from "../../src/engine/data";
import type { FutureWorld, GameContext, GameTree, Kpis, Mechanism, Move, Opportunity, Tripwire, WorldState } from "../../src/engine/types";
import { quarterLabel } from "../../src/engine/world/calendar";
import { buildInitialState } from "../../src/engine/world/initialState";
import { addChild, createRoot } from "../../src/engine/world/tree";
import { testFutureWorld } from "../fixtures";

export function thansenCtx(): GameContext {
  return resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, createFileProviders(bundle));
}

export function move(id: string, title: string, extra: Partial<Move> = {}): Move {
  return {
    id,
    title,
    posture: "attack",
    actions: [{ lever: "capacity", action: "open_stores", params: { n: 4, city: "helsinki-region" }, timing: "now" }],
    rationale: `Rationale for ${title}`,
    source: "analyst",
    ...extra,
  };
}

export function world(id: string, kind: FutureWorld["kind"], title: string, simShare: number, kpiPreview: Partial<Kpis>, extra: Partial<FutureWorld> = {}): FutureWorld {
  return {
    ...testFutureWorld(),
    id,
    kind,
    title,
    narrative: `${title}: narrative.`,
    simShare,
    estimatedLikelihood: Math.min(1, simShare * 0.8),
    plausibility: simShare >= 0.3 ? "high" : simShare >= 0.1 ? "medium" : "low",
    isCriticalRisk: kind === "critical_risk",
    kpiPreview,
    mechanismIds: [],
    newOpportunityHints: [],
    ...extra,
  };
}

export const MECHANISMS: Mechanism[] = [
  {
    id: "m-price-war",
    title: "Incumbent price war",
    chain: ["incumbent sees share loss", "matches entrant prices", "entrant margin squeezed", "cash burn"],
    frequency: 0.35,
    affectedKpis: ["priceIndex", "grossMarginPct", "cash"],
    thresholds: [{ metric: "grossMarginPct", value: 30, direction: "below", description: "Gross margin below 30% makes the store model loss-making" }],
    evidence: [{ kind: "analogy", ref: "analogy-x", confidence: "estimate" }],
    kind: "risk",
  },
  {
    id: "m-distributor",
    title: "Single distributor leverage",
    chain: ["single distributor", "weak bargaining power", "price concessions"],
    frequency: 0.2,
    affectedKpis: ["grossMarginPct"],
    evidence: [],
    kind: "risk",
  },
  {
    id: "m-click",
    title: "Click and collect pull",
    chain: ["online browsing", "pickup in store", "basket growth"],
    frequency: 0.3,
    affectedKpis: ["onlineRevenueQ"],
    evidence: [{ kind: "data", ref: "d-1", confidence: "estimate" }],
    kind: "opportunity",
  },
];

const tw = (id: string, signal: string, threshold: string, status: Tripwire["status"]): Tripwire => ({
  id,
  signal,
  source: "Competitor price monitoring",
  threshold,
  frequency: "monthly",
  revisitDecision: `Revisit the rollout pace if ${signal.toLowerCase()} persists`,
  status,
});

const opp = (kind: Opportunity["kind"], title: string): Opportunity => ({
  id: `o-${title}`,
  kind,
  title,
  description: title,
  triggeredBy: [],
  suggestedLevers: ["price"],
  urgency: 2,
  createdRound: 1,
  source: "rule",
});

function stateAt(parent: WorldState, round: number, kpis: Partial<Kpis>, extra: Partial<WorldState> = {}): WorldState {
  const s = structuredClone(parent);
  s.meta.round = round;
  s.meta.quarterLabel = quarterLabel(s.meta, round);
  Object.assign(s.company.kpis, kpis);
  Object.assign(s, extra);
  return s;
}

export interface Fixture {
  ctx: GameContext;
  tree: GameTree;
  /** Path A: open stores, then add click and collect (baseline world). */
  A: string;
  /** Path B: acquire, then integrate (critical-risk world, cash < 0). */
  B: string;
  /** Path C: open stores, then pause (critical world, survives). */
  C: string;
  /** Path D: same move as A, critical-risk world instead. */
  D: string;
}

export function buildFixture(ctx: GameContext = thansenCtx()): Fixture {
  const s0 = buildInitialState(ctx, 42);
  s0.mechanisms = [];
  let tree = createRoot(s0);
  const root = tree.nodes[tree.rootId].state;

  const mOpen = move("mv-open", "Open 4 stores in the capital region");
  const mAcq = move("mv-acq", "Acquire a small chain", { posture: "adapt" });
  const mClick = move("mv-click", "Add click and collect", { actions: [{ lever: "channel", action: "enable_click_collect", params: { n: 1 }, timing: "conditional", condition: "competitor price index < 0.92" }], assumptions: [{ id: "as-click", text: "Pickup lockers are available at all sites", confidence: "assumption", provenance: "assumption", owner: "coo", value: "yes" }] });
  const mPause = move("mv-pause", "Pause openings and hold prices", { posture: "defend" });
  const mInteg = move("mv-integ", "Integrate the chain and open 4 more", { posture: "attack" });

  const priceWar = world("w-price-war", "critical_risk", "Price war", 0.2, { cash: 7_000_000, ebitQ: -1_500_000, revenueQ: 1_200_000 }, { mechanismIds: ["m-price-war"], newOpportunityHints: ["Differentiate on tyre fitting service"], assumptions: [{ id: "as-supplyChain", text: "Served from the nearest existing DC", confidence: "assumption", provenance: "assumption", owner: "coo" }] });
  const squeeze = world("w-squeeze", "critical_risk", "Distributor squeeze", 0.25, { cash: -500_000, ebitQ: -2_000_000, revenueQ: 1_000_000, homeMarketStrain: 1.2 }, { mechanismIds: ["m-distributor"] });
  const rent = world("w-rent", "critical_risk", "Landlord rent shock", 0.15, { cash: 5_000_000, ebitQ: -600_000, revenueQ: 2_000_000 });

  // Round 1
  const n1State = stateAt(root, 1, { storesOpen: 2, storesPipeline: 2, revenueQ: 1_400_000, ebitQ: -300_000, cash: 9_500_000, marketSharePct: 0.4, capexCommitted: 2_000_000 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "ok")], mechanisms: [MECHANISMS[0]] });
  ({ tree } = addChild(tree, "n0", { id: "n1", state: n1State, moveTaken: mOpen, worlds: [world("w-hold", "baseline", "Incumbents hold prices", 0.5, { cash: 9_500_000, revenueQ: 1_400_000 }), priceWar, world("w-niche", "discovery", "Niche demand surprise", 0.3, { cash: 10_000_000, revenueQ: 1_800_000 })], chosenWorldId: "w-hold", mechanisms: MECHANISMS.slice(0, 1) }));
  const n2State = stateAt(root, 1, { storesOpen: 3, revenueQ: 2_000_000, ebitQ: -200_000, cash: 8_000_000, marketSharePct: 0.7 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "ok")], mechanisms: [MECHANISMS[1]] });
  ({ tree } = addChild(tree, "n0", { id: "n2", state: n2State, moveTaken: mAcq, worlds: [world("w-acq-ok", "baseline", "Chain integrates smoothly", 0.4, { cash: 8_000_000, revenueQ: 2_000_000 }), squeeze, world("w-synergy", "discovery", "Supplier synergies", 0.35, { cash: 8_500_000 })], chosenWorldId: "w-acq-ok", mechanisms: MECHANISMS.slice(1, 2) }));

  // Round 2
  const n3State = stateAt(n1State, 2, { storesOpen: 4, onlineRevenueQ: 300_000, revenueQ: 2_600_000, ebitQ: 150_000, cash: 8_800_000, marketSharePct: 0.9, grossMarginPct: 36 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "warning")], opportunities: [opp("opportunity", "Spring tyre season demand")], nextActions: [mPause] });
  ({ tree } = addChild(tree, "n1", { id: "n3", state: n3State, moveTaken: mClick, worlds: [world("w-click-ok", "baseline", "Click and collect takes off", 0.55, { cash: 8_800_000, revenueQ: 2_600_000 }), rent, world("w-click-slow", "other", "Slow adoption", 0.2, { cash: 8_900_000 })], chosenWorldId: "w-click-ok" }));
  const n4State = stateAt(n2State, 2, { storesOpen: 6, revenueQ: 2_200_000, ebitQ: -2_000_000, cash: -1_200_000, marketSharePct: 0.8, grossMarginPct: 27, homeMarketStrain: 1.2, priceIndex: 0.9 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "tripped")], mechanisms: [MECHANISMS[0], MECHANISMS[1]] });
  ({ tree } = addChild(tree, "n2", { id: "n4", state: n4State, moveTaken: mInteg, worlds: [world("w-integ-ok", "baseline", "Integration on plan", 0.3, { cash: 6_000_000, revenueQ: 3_000_000 }), squeeze, world("w-integ-slow", "other", "Integration slips", 0.25, { cash: 5_000_000 })], chosenWorldId: "w-squeeze" }));
  const n5State = stateAt(n1State, 2, { storesOpen: 2, revenueQ: 1_200_000, ebitQ: -1_200_000, cash: 6_000_000, marketSharePct: 0.3, grossMarginPct: 31, priceIndex: 0.95 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "warning")] });
  ({ tree } = addChild(tree, "n1", { id: "n5", state: n5State, moveTaken: mPause, worlds: [world("w-pause-ok", "baseline", "Leader keeps prices", 0.45, { cash: 9_000_000 }), priceWar, world("w-pause-x", "other", "Share erosion", 0.2, { cash: 8_000_000 })], chosenWorldId: "w-price-war" }));
  const n6State = stateAt(n1State, 2, { storesOpen: 4, revenueQ: 1_900_000, ebitQ: -800_000, cash: 7_000_000, marketSharePct: 0.6, grossMarginPct: 32 }, { tripwires: [tw("tw-price", "Leader price index", "leader price index < 0.92", "warning")] });
  ({ tree } = addChild(tree, "n1", { id: "n6", state: n6State, moveTaken: mClick, worlds: [world("w-click-ok", "baseline", "Click and collect takes off", 0.55, { cash: 8_800_000, revenueQ: 2_600_000 }), priceWar, world("w-click-slow", "other", "Slow adoption", 0.2, { cash: 8_900_000 })], chosenWorldId: "w-price-war" }));

  return { ctx, tree, A: "n3", B: "n4", C: "n5", D: "n6" };
}
