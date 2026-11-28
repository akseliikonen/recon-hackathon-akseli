// Fake round loop: parse / suggest / run / more / choose / report.
// Plausible, deterministic, built from the packs. Numbers are illustrative only;
// the real engine (trajectory sampling + state model) replaces all of this.
import type {
  ActorReaction,
  AgentTraceStep,
  Assumption,
  CompetitorDef,
  Effect,
  Evidence,
  FutureWorld,
  GameContext,
  GameTree,
  Kpis,
  LeverAction,
  LeverId,
  Mechanism,
  Move,
  Opportunity,
  ReactionOption,
  ReactionTree,
  Report,
  RoundResult,
  TrajectoryStats,
  TreeNode,
  WorldState,
} from "../../../engine/types";
import { money, quarterLabel } from "../../lib/format";
import { byShare, marketLeader } from "../../lib/market";
import type { ChooseWorldResult, ParseMoveResult, SuggestMovesResult } from "../types";

const KEYWORDS: { re: RegExp; lever: LeverId; action: string; label: string }[] = [
  { re: /price|discount|cheap|undercut|premium/i, lever: "price", action: "adjust_price", label: "a pricing change" },
  { re: /store|open|site|footprint|shop/i, lever: "capacity", action: "open_stores", label: "a change in store capacity" },
  { re: /city|region|locat|capital|coast/i, lever: "location", action: "select_cities", label: "a location choice" },
  { re: /online|e-?com|web|click|marketplace|b2b|workshop/i, lever: "channel", action: "enable", label: "a channel change" },
  { re: /market|campaign|brand|aware|advert/i, lever: "marketing", action: "set_spend", label: "a marketing push" },
  { re: /acqui|buy|partner|jv|joint|franchise|supplier|landlord/i, lever: "partnership", action: "negotiate", label: "a partnership or deal" },
  { re: /budget|capex|financ|loan|capital|invest/i, lever: "finance", action: "set_budget", label: "a financing decision" },
  { re: /hire|staff|manager|team|wage|train/i, lever: "people", action: "hire", label: "a people decision" },
  { re: /logist|warehouse|dc|deliver|supply/i, lever: "operations", action: "adjust_logistics", label: "an operations change" },
  { re: /wait|delay|pause|later|accelerat|faster/i, lever: "timing", action: "adjust_timing", label: "a timing change" },
  { re: /exit|close|withdraw|stop/i, lever: "exit", action: "scale_back", label: "a scale-back" },
];

export function fakeParseMove(text: string): ParseMoveResult {
  const trimmed = text.trim();
  const hits = KEYWORDS.filter((k) => k.re.test(trimmed));
  const amount = /(\d+(?:[.,]\d+)?)/.exec(trimmed)?.[1];
  const actions: LeverAction[] = (hits.length > 0 ? hits : [{ lever: "operations" as LeverId, action: "custom", label: "an operational change" }]).map((h) => ({
    lever: h.lever,
    action: h.action,
    params: (amount ? { note: trimmed, amount: Number(amount.replace(",", ".")) } : { note: trimmed }) as LeverAction["params"],
    timing: "now" as const,
  }));
  const requiredAssumptions: Assumption[] = [];
  const warnings: string[] = [];
  if (hits.length === 0) {
    warnings.push("Could not map this onto a specific lever; treated as an operational change.");
    requiredAssumptions.push({
      id: "as-custom-unmapped",
      text: `"${trimmed}" has no measurable effect until its cost and timing are stated.`,
      confidence: "placeholder",
      provenance: "assumption",
      owner: "strategy_analyst",
      editable: true,
    });
  }
  if (!amount) {
    requiredAssumptions.push({
      id: "as-custom-size",
      text: "No size or budget was given; a moderate scale is assumed.",
      confidence: "assumption",
      provenance: "assumption",
      owner: "strategy_analyst",
      editable: true,
    });
  }
  const labels = hits.map((h) => h.label);
  return {
    move: {
      id: `move-custom-${hash(trimmed)}`,
      title: trimmed.length > 64 ? `${trimmed.slice(0, 61)}…` : trimmed,
      posture: /wait|delay|pause/i.test(trimmed) ? "wait" : /exit|close|withdraw/i.test(trimmed) ? "retreat" : "adapt",
      actions,
      rationale: trimmed,
      source: "player_custom",
      assumptions: requiredAssumptions,
    },
    interpretation: labels.length > 0 ? `${cap(labels.join(" plus "))}${amount ? ` (${amount})` : ""}.` : "An operational change with no direct lever.",
    warnings,
    requiredAssumptions,
  };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function fakeSuggestMoves(state: WorldState, ctx: GameContext): SuggestMovesResult {
  const leader = marketLeader(ctx.industry.competitors);
  const cur = ctx.industry.currency;
  const mk = (id: string, title: string, posture: Move["posture"], rationale: string, actions: LeverAction[]): Move => ({
    id: `move-r${state.meta.round}-${id}`,
    title,
    posture,
    actions,
    rationale,
    source: "analyst",
  });
  const moves: Move[] = [
    mk("campaign", "Launch a seasonal awareness campaign", "attack", "Awareness, not price, limited earlier entrants; the next peak is the cheapest moment to buy it.", [
      { lever: "marketing", action: "set_spend", params: { marketingQ: 600_000 }, timing: "now" },
    ]),
    mk("service", "Add fitting and service bays to every store", "adapt", `${leader?.name ?? "The leader"} can match prices in weeks but not a service format.`, [
      { lever: "assortment", action: "add_service", params: { service: "fitting" }, timing: "next_quarter" },
    ]),
    mk("lease", "Lock two-year rent caps before trading history exists", "defend", "Landlords ask an entrant premium until the first stores trade; fix terms now.", [
      { lever: "partnership", action: "negotiate", params: { counterparty: "landlords", term: "rent_cap" }, timing: "now" },
    ]),
    mk("hold", "Hold the plan and watch the price response", "wait", "One more quarter shows whether the leader matches broadly or only on overlap.", [
      { lever: "none", action: "keep_plan", params: {}, timing: "now" },
    ]),
    mk("slow", "Slow the rollout to protect cash", "retreat", `Keeps ${money(state.company.kpis.cash * 0.3, cur)} uncommitted until the first peak is in.`, [
      { lever: "timing", action: "set_pace", params: { storesPerQuarter: 1 }, timing: "now" },
    ]),
  ];
  return { moves, opportunities: state.opportunities };
}

function ev(kind: Evidence["kind"], ref: string, confidence: Evidence["confidence"] = "estimate"): Evidence {
  return { kind, ref, confidence };
}

function option(
  actorId: string,
  n: number,
  action: string,
  title: string,
  description: string,
  likelihood: number,
  effects: Effect[],
  rationale: string,
  evidence: Evidence[],
  visibility: "public" | "private" = "public",
): ReactionOption {
  return {
    id: `${actorId}-o${n}`,
    actorId,
    title,
    description,
    action,
    reactionType: action,
    likelihood,
    effects,
    rationale,
    evidence,
    confidence: "assumption",
    visibility,
  };
}

function toReaction(o: ReactionOption, actorName: string, wave: number): ActorReaction {
  return {
    actorId: o.actorId,
    actorName,
    wave,
    optionId: o.id,
    action: o.action,
    reactionType: o.reactionType,
    title: o.title,
    description: o.description,
    effects: o.effects,
    rationale: o.rationale,
    evidence: o.evidence,
    visibility: o.visibility,
  };
}

export function fakeRunRound(node: TreeNode, move: Move, ctx: GameContext, resample = 0): RoundResult {
  const { industry, country, company } = ctx;
  const state = node.state;
  const round = state.meta.round + 1;
  const k = state.company.kpis;
  const [leader, second]: (CompetitorDef | undefined)[] = byShare(industry.competitors);
  const landlord = industry.partnerTypes[0];
  const segment = industry.customerSegments[0];
  const internal = company.stakeholders[0];
  const leaderId = leader?.id ?? "leader";
  const leaderName = leader?.name ?? "The leader";
  const analogy = country.analogies[0]?.id ?? "analogy";
  const baseRate = industry.baseRates[0]?.id ?? "base-rate";

  const oMatch = option(leaderId, 1, "price_match", "Match prices on overlapping lines", `${leaderName} matches the entrant on the comparable basket.`, 0.6, [{ path: `actors.${leaderId}.kpis.priceIndex`, op: "mul", value: 0.95, reason: "Targeted price match" }], "Protects share where the ranges overlap; done before against an entrant.", [ev("data", baseRate), ev("analogy", analogy)]);
  const oIgnore = option(leaderId, 2, "ignore", "Watch, no visible reaction", `${leaderName} treats the entry as too small to answer.`, 0.25, [], "The entrant's footprint is below its attention threshold.", [ev("assumption", "footprint-threshold", "assumption")]);
  const oBlock = option(leaderId, 3, "open_nearby", "Announce a blocking store", `${leaderName} signs a lease next to the entrant's first site.`, 0.15, [{ path: `actors.${leaderId}.kpis.stores`, op: "add", value: 1, reason: "Blocking store" }], "Used once before against a foreign entrant.", [ev("analogy", analogy)]);
  const oRent = option(landlord?.id ?? "landlords", 1, "rent_premium", "Ask an entrant premium", "First leases come 8–12% above market with ten-year terms.", 0.45, [{ path: "company.operating.costMult", op: "mul", value: 1.03, reason: "Rent premium" }], "No local trading history to underwrite.", [ev("assumption", "landlord-risk", "assumption")], "private");
  const oIncentive = option(landlord?.id ?? "landlords", 2, "offer_incentive", "Offer rent-free months", "A park with vacancies offers six rent-free months.", 0.55, [{ path: "company.operating.costMult", op: "mul", value: 0.99, durationRounds: 2, reason: "Fit-out incentive" }], "Vacancy outweighs tenant risk at two sites.", [ev("assumption", "vacancy", "assumption")], "private");
  const oTrial = option(segment?.id ?? "customers", 1, "trial", "Early trial in the seasonal peak", "Price-led buyers try the new chain for seasonal maintenance.", 0.5, [{ path: "company.kpis.awareness", op: "add", value: 0.04, reason: "Trial" }], "A visibly cheaper basket within 20 minutes of home.", [ev("data", "segment-switching")]);
  const oWait = option(segment?.id ?? "customers", 2, "wait_and_see", "Wait until the next season", "Most buyers stay with their usual chain this quarter.", 0.5, [], "Low awareness and habit.", [ev("analogy", analogy)]);
  const oFreeze = option(internal?.id ?? "cfo", 1, "demand_business_case", "Ask for a revised business case", `${internal?.name ?? "The CFO"} holds the next tranche until margins are re-forecast.`, 0.4, [], "A price match cuts the gross margin the case was built on.", [ev("assumption", "covenant-headroom", "assumption")], "private");
  const oSupport = option(internal?.id ?? "cfo", 2, "support", "Back the plan", "The plan stays funded as approved.", 0.6, [], "Losses are within the approved case.", [ev("data", "entry-budget")], "private");

  const reactionTree: ReactionTree = {
    id: `rt-${node.id}-${move.id}`,
    nodeId: node.id,
    moveId: move.id,
    seed: state.meta.seed,
    waves: [
      {
        wave: 1,
        entries: [
          { actorId: leaderId, agentId: "competitor", group: "red", wave: 1, options: [oMatch, oIgnore, oBlock], observed: ["Public store announcements", "Shelf prices"], source: "mock" },
          { actorId: landlord?.id ?? "landlords", agentId: "channel_partners", group: "green", wave: 1, options: [oRent, oIncentive], observed: ["Lease enquiries"], source: "mock" },
        ],
      },
      { wave: 2, entries: [{ actorId: segment?.id ?? "customers", agentId: "customer_demand", group: "green", wave: 2, options: [oTrial, oWait], observed: ["Prices", "Store locations", "Press coverage"], source: "mock" }] },
      { wave: 3, entries: [{ actorId: internal?.id ?? "cfo", agentId: "internal_finance", group: "blue_internal", wave: 3, options: [oFreeze, oSupport], observed: ["Management accounts", "Competitor price checks"], source: "mock" }] },
    ],
    surprises: industry.surprises.map((s) => ({ id: `s-${s.id}`, title: s.title, description: s.description, category: s.category, likelihood: s.chancePerRound.value, effects: s.effects, source: "list" as const, surpriseId: s.id })),
    macroDrift: [],
    createdAt: `round-${round}`,
  };

  const mechanisms: Mechanism[] = [
    {
      id: "m-price-squeeze",
      title: "Price match squeezes the launch margin",
      chain: ["Entry below the leader's price", "Leader matches overlapping lines", "Price gap closes", "Gross margin falls", "Break-even moves out"],
      frequency: 0.58,
      affectedKpis: ["grossMarginPct", "ebitQ", "cash"],
      thresholds: [{ metric: `actors.${leaderId}.kpis.priceIndex`, value: 0.94, direction: "below", description: "Below this the entrant's price advantage is gone." }],
      evidence: [ev("data", baseRate), ev("analogy", analogy)],
      kind: "risk",
    },
    {
      id: "m-awareness-gate",
      title: "Awareness, not price, gates early sales",
      chain: ["Low awareness at launch", "Trial limited to price-led buyers", "Sales per store under plan", "Ramp-up stretches by two quarters"],
      frequency: 0.44,
      affectedKpis: ["revenueQ", "awareness"],
      evidence: [ev("analogy", analogy)],
      kind: "dependency",
    },
    {
      id: "m-landlord-leverage",
      title: "Vacant parks trade rent for a new anchor",
      chain: ["Entrant seeks several sites at once", "Landlord with vacancies competes for the tenant", "Rent-free months", "Lower fixed cost in year 1"],
      frequency: 0.31,
      affectedKpis: ["opexQ", "cash"],
      evidence: [ev("assumption", "vacancy", "assumption")],
      kind: "opportunity",
    },
  ];

  const shift = resample * 0.03;
  const preview = (revenue: number, gm: number, cashDelta: number, share: number, awareness: number): Partial<Kpis> => ({
    revenueQ: Math.round(revenue),
    grossMarginPct: gm,
    cash: Math.round(k.cash + cashDelta),
    marketSharePct: share,
    awareness,
  });
  const baseRev = Math.max(300_000, industry.levers.matureRevenuePerStoreQ.value * 1.2);
  const worlds: FutureWorld[] = [
    {
      id: `w-${round}-baseline${resample ? `-r${resample}` : ""}`,
      kind: "baseline",
      title: `${leaderName} matches on overlap; trial builds slowly`,
      narrative: `${leaderName} cuts prices on the lines both chains carry. The price gap narrows, early buyers still come for the seasonal peak, and the first stores trade about a fifth under plan.`,
      simShare: 0.46 - shift,
      plausibility: "high",
      estimatedLikelihood: 0.44,
      trajectoryIds: ["t-004", "t-017", "t-112"],
      effects: [...oMatch.effects, ...oTrial.effects, ...oIncentive.effects],
      reactions: [toReaction(oMatch, leaderName, 1), toReaction(oIncentive, landlord?.name ?? "Landlords", 1), toReaction(oTrial, segment?.name ?? "Customers", 2), toReaction(oSupport, internal?.name ?? "CFO", 3)],
      causalTimeline: [
        { id: "cs-b1", order: 0, round, wave: 0, actorId: "player", action: move.title, why: "The committed move becomes public.", changed: ["Entry announced"], eventIds: [], evidence: [] },
        { id: "cs-b2", order: 1, round, wave: 1, actorId: leaderId, action: oMatch.title, why: oMatch.rationale, changed: [`${leaderName} price index −5%`], eventIds: [], evidence: oMatch.evidence },
        { id: "cs-b3", order: 2, round, wave: 2, actorId: segment?.id ?? "customers", action: oTrial.title, why: oTrial.rationale, changed: ["Awareness +4 pts"], eventIds: [], evidence: oTrial.evidence },
      ],
      mechanismIds: ["m-price-squeeze", "m-awareness-gate"],
      kpiPreview: preview(baseRev, industry.margin.baseGmPct.value - 1.5, -2_400_000, 0.3, 0.09),
      distribution: [{ kpi: "revenueQ", bands: [{ label: "under plan by >30%", share: 0.22 }, { label: "under plan by 10–30%", share: 0.51 }, { label: "at or above plan", share: 0.27 }] }],
      rationale: [ev("data", baseRate), ev("analogy", analogy)],
      newOpportunityHints: ["Differentiate on fitting and service where a price match cannot follow"],
      isCriticalRisk: false,
    },
    {
      id: `w-${round}-risk${resample ? `-r${resample}` : ""}`,
      kind: "critical_risk",
      title: "Price match, entrant rents and a held tranche arrive together",
      narrative: `${leaderName} matches broadly, the first leases carry an entrant premium, and ${internal?.name ?? "the CFO"} holds the next tranche. Openings slip a quarter and miss the seasonal peak.`,
      simShare: 0.14 + shift / 2,
      plausibility: "medium",
      estimatedLikelihood: 0.16,
      trajectoryIds: ["t-041", "t-203"],
      effects: [...oMatch.effects, ...oRent.effects],
      reactions: [toReaction(oMatch, leaderName, 1), toReaction(oRent, landlord?.name ?? "Landlords", 1), toReaction(oWait, segment?.name ?? "Customers", 2), toReaction(oFreeze, internal?.name ?? "CFO", 3)],
      causalTimeline: [
        { id: "cs-r1", order: 0, round, wave: 1, actorId: leaderId, action: oMatch.title, why: oMatch.rationale, changed: [`${leaderName} price index −5%`], eventIds: [], evidence: oMatch.evidence },
        { id: "cs-r2", order: 1, round, wave: 1, actorId: landlord?.id ?? "landlords", action: oRent.title, why: oRent.rationale, changed: ["Store opex +3%"], eventIds: [], evidence: oRent.evidence },
        { id: "cs-r3", order: 2, round, wave: 3, actorId: internal?.id ?? "cfo", action: oFreeze.title, why: oFreeze.rationale, changed: ["Next capex tranche on hold"], eventIds: [], evidence: oFreeze.evidence },
      ],
      mechanismIds: ["m-price-squeeze"],
      kpiPreview: preview(baseRev * 0.55, industry.margin.baseGmPct.value - 3.5, -4_100_000, 0.15, 0.06),
      rationale: [ev("analogy", analogy), ev("assumption", "covenant-headroom", "assumption")],
      newOpportunityHints: ["Pre-agree the tranche conditions with finance before launch"],
      isCriticalRisk: true,
    },
    {
      id: `w-${round}-discovery${resample ? `-r${resample}` : ""}`,
      kind: "discovery",
      title: "A landlord with vacancies offers a multi-site deal",
      narrative: `${second?.name ?? "A rival"} hesitates, and a retail-park owner offers rent-free months for a multi-site commitment. The fixed-cost base of year 1 drops if the company can decide quickly.`,
      simShare: 0.21 + shift / 2,
      plausibility: "medium",
      estimatedLikelihood: 0.2,
      trajectoryIds: ["t-066", "t-150", "t-271"],
      effects: [...oIncentive.effects, ...oTrial.effects],
      reactions: [toReaction(oIgnore, leaderName, 1), toReaction(oIncentive, landlord?.name ?? "Landlords", 1), toReaction(oTrial, segment?.name ?? "Customers", 2), toReaction(oSupport, internal?.name ?? "CFO", 3)],
      causalTimeline: [
        { id: "cs-d1", order: 0, round, wave: 1, actorId: landlord?.id ?? "landlords", action: oIncentive.title, why: oIncentive.rationale, changed: ["Store opex −1% for two quarters"], eventIds: [], evidence: oIncentive.evidence },
        { id: "cs-d2", order: 1, round, wave: 2, actorId: segment?.id ?? "customers", action: oTrial.title, why: oTrial.rationale, changed: ["Awareness +4 pts"], eventIds: [], evidence: oTrial.evidence },
      ],
      mechanismIds: ["m-landlord-leverage", "m-awareness-gate"],
      kpiPreview: preview(baseRev * 1.15, industry.margin.baseGmPct.value, -1_700_000, 0.35, 0.1),
      rationale: [ev("assumption", "vacancy", "assumption")],
      newOpportunityHints: ["Multi-site lease with rent-free months, open for one quarter"],
      isCriticalRisk: false,
    },
  ];

  const trajectoryStats: TrajectoryStats = {
    n: 300,
    kept: 25,
    beamWidth: 5,
    depth: 4,
    seed: `${state.meta.seed}${resample ? `:${resample}` : ""}`,
    clusters: 4,
    kpis: [
      { kpi: "revenueQ", mean: baseRev * 0.95, p5: baseRev * 0.45, p50: baseRev, p95: baseRev * 1.3, min: baseRev * 0.3, max: baseRev * 1.45 },
      { kpi: "cash", mean: k.cash - 2_600_000, p5: k.cash - 4_400_000, p50: k.cash - 2_400_000, p95: k.cash - 1_500_000, min: k.cash - 5_000_000, max: k.cash - 1_200_000 },
    ],
    distribution: [{ kpi: "revenueQ", bands: [{ label: "under plan by >30%", share: 0.24 }, { label: "under plan by 10–30%", share: 0.43 }, { label: "at or above plan", share: 0.33 }] }],
    optionFrequencies: [
      { actorId: leaderId, optionId: oMatch.id, share: 0.6 },
      { actorId: leaderId, optionId: oIgnore.id, share: 0.25 },
      { actorId: leaderId, optionId: oBlock.id, share: 0.15 },
    ],
    surpriseFrequencies: industry.surprises.map((s) => ({ surpriseId: s.id, share: s.chancePerRound.value })),
  };

  const step = (i: number, agentId: string, role: string, group: AgentTraceStep["group"], wave: number, phase: AgentTraceStep["phase"], summary: string, actorIds?: string[], reactsTo?: string[]): AgentTraceStep => ({
    id: `tr-${round}-${i}`,
    agentId,
    role,
    group,
    wave,
    phase,
    startedAt: i * 400,
    durationMs: 380,
    summary,
    effectsCount: 1,
    mode: "mock",
    ...(actorIds ? { actorIds } : {}),
    ...(reactsTo ? { reactsTo } : {}),
  });
  const agentTrace: AgentTraceStep[] = [
    step(0, "director", "Director", "white", 0, "ACTORS_REACT", "Activated 2 actors for wave 1.", [leaderId, landlord?.id ?? "landlords"]),
    step(1, "competitor", "Competitor agent", "red", 1, "ACTORS_REACT", `${leaderName}: 3 reaction options.`, [leaderId], ["player"]),
    step(2, "channel_partners", "Partner agent", "green", 1, "ACTORS_REACT", `${landlord?.name ?? "Landlords"}: 2 reaction options.`, [landlord?.id ?? "landlords"], ["player"]),
    step(3, "customer_demand", "Customer agent", "green", 2, "ACTORS_REACT", `${segment?.name ?? "Customers"}: 2 reaction options.`, [segment?.id ?? "customers"], [leaderId]),
    step(4, "internal_finance", "Internal agent", "blue_internal", 3, "ACTORS_REACT", `${internal?.name ?? "CFO"}: 2 reaction options.`, [internal?.id ?? "cfo"], [leaderId]),
    step(5, "sampler", "Trajectory sampler", "system", 3, "UPDATE_WORLD", "Sampled 300 trajectories, kept 25 after beam pruning."),
    step(6, "pattern_discovery", "Pattern discovery", "white", 3, "UPDATE_WORLD", "Found 3 recurring mechanisms."),
    step(7, "scenario_selection", "Scenario selection", "white", 3, "UPDATE_WORLD", "Selected 3 future worlds: baseline, critical risk, discovery."),
  ];

  return { worlds, mechanisms, trajectoryStats, reactionTree, agentTrace, warnings: [] };
}

export function fakeChooseWorld(tree: GameTree, nodeId: string, move: Move, worlds: FutureWorld[], worldId: string, ctx: GameContext): ChooseWorldResult {
  const parent = tree.nodes[nodeId];
  if (!parent) throw new Error(`Unknown node ${nodeId}`);
  const world = worldId === "worst" ? worlds.find((w) => w.isCriticalRisk) ?? worlds[worlds.length - 1] : worlds.find((w) => w.id === worldId);
  if (!world) throw new Error(`Unknown world ${worldId}`);
  const state = structuredClone(parent.state);
  const round = parent.state.meta.round + 1;
  state.meta.round = round;
  state.meta.quarterLabel = quarterLabel(state.meta.startYear, state.meta.startQuarter, round);
  state.meta.phase = "COMPANY_RESPONDS";
  state.meta.originMoveId = move.id;
  const before = parent.state.company.kpis;
  Object.assign(state.company.kpis, world.kpiPreview);
  state.company.strategy.activeMoves = [...state.company.strategy.activeMoves, move];
  state.causalTimeline = [...state.causalTimeline, ...world.causalTimeline];
  state.memory.lastRounds = [
    ...state.memory.lastRounds,
    { round, quarterLabel: state.meta.quarterLabel, moveTitle: move.title, worldTitle: world.title, summary: world.narrative, keyEvents: world.reactions.map((r) => `${r.actorName}: ${r.title}`), kpis: world.kpiPreview },
  ];
  const opportunities: Opportunity[] = world.newOpportunityHints.map((hint, i) => ({
    id: `op-${round}-${i}`,
    kind: world.isCriticalRisk ? "threat" : "opportunity",
    title: hint,
    description: hint,
    triggeredBy: [],
    suggestedLevers: ["partnership", "marketing"],
    urgency: 2,
    createdRound: round,
    source: "analyst",
    expiresRound: round + 2,
  }));
  state.opportunities = opportunities;
  const id = `n-${round}-${hash(`${nodeId}|${move.id}|${world.id}`)}`;
  const kpiKeys = Object.keys(world.kpiPreview) as (keyof Kpis)[];
  const child: TreeNode = {
    id,
    parentId: parent.id,
    round,
    kind: "outcome",
    state,
    moveTaken: move,
    worlds,
    chosenWorldId: world.id,
    pathPlausibility: parent.pathPlausibility * world.simShare,
    pathEstimatedLikelihood: (parent.pathEstimatedLikelihood ?? 1) * world.estimatedLikelihood,
    diffFromParent: {
      kpis: kpiKeys.map((key) => ({ key, from: before[key], to: state.company.kpis[key], delta: state.company.kpis[key] - before[key] })),
      changes: [],
      summary: world.causalTimeline.flatMap((s) => s.changed),
    },
    createdAt: `round-${round}`,
    childIds: [],
    label: world.title,
  };
  const nextTree: GameTree = {
    ...tree,
    nodes: { ...tree.nodes, [parent.id]: { ...parent, childIds: [...parent.childIds, id] }, [id]: child },
    currentId: id,
  };
  return { tree: nextTree, childNode: child, opportunities, suggestedMoves: fakeSuggestMoves(state, ctx).moves };
}

export function fakeReport(tree: GameTree, leafIds: string[]): Report {
  const pathTo = (leafId: string): TreeNode[] => {
    const out: TreeNode[] = [];
    let cur: TreeNode | undefined = tree.nodes[leafId];
    while (cur) {
      out.unshift(cur);
      cur = cur.parentId ? tree.nodes[cur.parentId] : undefined;
    }
    return out;
  };
  const paths = leafIds.map((leafId, i) => {
    const nodes = pathTo(leafId);
    const leaf = nodes[nodes.length - 1];
    return {
      leafId,
      label: `Path ${String.fromCharCode(65 + i)}`,
      pathPlausibility: leaf?.pathPlausibility ?? 1,
      series: nodes.map((n) => ({ round: n.round, quarterLabel: n.state.meta.quarterLabel, kpis: { revenueQ: n.state.company.kpis.revenueQ, cash: n.state.company.kpis.cash, marketSharePct: n.state.company.kpis.marketSharePct } })),
      strengthen: ["Agree tranche conditions with finance before launch", "Secure rent caps before the first stores trade"],
      robustness: 0.5,
    };
  });
  const root = tree.nodes[tree.rootId];
  return {
    compare: { paths, ranking: [...leafIds], whatChanged: [] },
    memo: {
      plans: paths.map((p) => ({ leafId: p.leafId, title: p.label, summary: "Fake report: the real memo is built by the engine.", actions: pathTo(p.leafId).flatMap((n) => (n.moveTaken ? [n.moveTaken.title] : [])) })),
      contingencies: [],
      decisionPoints: [],
      risks: [],
      signalsToWatch: root?.state.tripwires ?? [],
      assumptionRegister: root?.state.company.assumptions ?? [],
      conditionalStrategy: "Proceed with the committed entry. If the leader's price index falls below 0.94, switch to the service-led plan. If entry cash falls below 25% of the envelope, suspend further openings.",
    },
    markdown: "# Decision memo (fake)\n",
  };
}
