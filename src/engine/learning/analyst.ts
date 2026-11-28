// The AI Analyst — Strategic Learning layer (PROMPT_UPDATE_2 §9–§16, §20–§21).
// Deterministic mock implementation: structured rules over themed candidates and the Leadership
// Belief State. No company-specific logic: everything specific comes from the packs and the org
// knowledge fixture. Internal numeric scores are only used for ranking and never shown as measures.
import type { FutureWorld, GameContext, Kpis, Move, WorldState } from "../types";
import type {
  Coverage,
  ExplorationBrief,
  FeedbackKind,
  InformationValue,
  InsightClass,
  LeadershipBeliefState,
  LearningResult,
  NextQuestion,
  Ordinal,
  SelectedWorld,
  StrategicInsight,
  Theme,
} from "./schemas";

/** A candidate future handed from the World Simulation layer to the Analyst. */
export interface LearningCandidate {
  world: FutureWorld;
  /** KPI change vs the decision-point state (code-computed). */
  kpiDelta: Partial<Kpis>;
  /** Share of the Director's candidate construction that resembles this future (internal only). */
  weight: number;
  /** Surprise categories present (from the reaction tree). */
  surpriseCategories?: string[];
  /** KPIs at the end of the analysis horizon. */
  horizonKpis?: Kpis;
}

const THEME_LABEL: Record<Theme, string> = {
  competitive_price: "competitor price response",
  competitive_escalation: "competitive escalation (marketing, loyalty, new stores)",
  customer_response: "customer trial and switching",
  resource_strain: "cross-market resource strain (management, logistics, capital shared with existing priorities)",
  capital: "cash and financing headroom",
  supplier_dependency: "supplier and logistics dependency",
  regulatory: "regulatory and public pressure",
  demand_upside: "demand upside",
};

const ORD: Record<Ordinal, number> = { high: 3, medium: 2, low: 1 };
const ordOf = (x: number): Ordinal => (x >= 2.5 ? "high" : x >= 1.5 ? "medium" : "low");

const PRICE_TYPES = new Set(["price_match", "undercut", "price_cut", "price_war", "promotion"]);
const ESCALATION_TYPES = new Set(["marketing_blitz", "loyalty_program", "open_nearby", "private_label", "supplier_exclusivity", "expand_online"]);
const INTERNAL_TYPES = new Set(["internal_capacity", "internal_priority", "internal_people"]);

// ---------------------------------------------------------------------------
// Candidate themes (World Simulation output → generic themes)
// ---------------------------------------------------------------------------

/** Theme contributions of one candidate (salience scores; reactions + horizon KPIs). */
export function themeScores(c: LearningCandidate, state: WorldState): Partial<Record<Theme, number>> {
  const sc: Partial<Record<Theme, number>> = {};
  const add = (t: Theme, v = 1) => (sc[t] = (sc[t] ?? 0) + v);
  const typeOf = (id: string) => state.actors[id]?.type;
  for (const r of c.world.reactions) {
    if (r.action === "ignore" || r.reactionType === "ignore") continue;
    const ty = typeOf(r.actorId);
    const w = r.effects.length >= 2 ? 1.5 : 1;
    const paths = r.effects.map((e) => e.path);
    if (PRICE_TYPES.has(r.reactionType) || paths.some((p) => p === "market.priceLevelIndex" || /actors\.[^.]+\.kpis\.priceIndex/.test(p))) add("competitive_price", w);
    if (ty === "competitor" && (ESCALATION_TYPES.has(r.reactionType) || r.effects.some((e) => e.path.endsWith(".posture") && e.value === "aggressive"))) add("competitive_escalation", w);
    if (r.reactionType === "supplier_exclusivity" || ty === "partner") add("supplier_dependency", w);
    if (r.reactionType === "lobby" || ty === "regulator" || ty === "public") add("regulatory", w);
    if (ty === "customer") add(r.reactionType === "word_of_mouth" || r.reactionType === "trial" || r.reactionType === "season_demand" ? "demand_upside" : "customer_response", 0.5 * w);
    if (ty === "internal" && (INTERNAL_TYPES.has(r.reactionType) || paths.some((p) => /logisticsCapacity|extraCostsQ|wageMult|serviceLevel/.test(p)))) add("resource_strain", w);
    if (r.reactionType === "internal_gate") add("capital", 0.5);
  }
  const h = c.horizonKpis;
  if (h) {
    if (h.homeMarketStrain > 1) add("resource_strain", 3);
    else if ((c.kpiDelta.homeMarketStrain ?? 0) > 0.1) add("resource_strain", 1);
    if (h.cash < 0) add("capital", 3);
  }
  for (const cat of c.surpriseCategories ?? []) {
    if (cat === "supply") add("supplier_dependency", 2);
    if (cat === "regulatory" || cat === "labour" || cat === "media") add("regulatory", 2);
    if (cat === "demand") add("demand_upside", 2);
    if (cat === "competitor") add("competitive_escalation", 2);
    if (cat === "macro") add("capital", 1);
  }
  return sc;
}

/** The candidate's most salient themes (max 3), used for selection and insights. */
export function candidateThemes(c: LearningCandidate, state: WorldState): Theme[] {
  return Object.entries(themeScores(c, state))
    .filter(([, v]) => (v ?? 0) >= 1)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 2)
    .map(([t]) => t as Theme);
}

/** Bad = the candidate hurts the company on balance (code-computed KPI deltas). */
function harm(c: LearningCandidate): number {
  const d = c.kpiDelta;
  return -((d.ebitQ ?? 0) + (d.cash ?? 0) / 4 + (d.revenueQ ?? 0) / 10) + Math.max(0, d.homeMarketStrain ?? 0) * 1e6;
}

// ---------------------------------------------------------------------------
// Leadership coverage (§8 epistemic rule)
// ---------------------------------------------------------------------------

export interface CoverageInfo {
  coverage: Coverage;
  refs: string[];
  benignAssumptions: { id: string; statement: string; sourceIds: string[] }[];
  explicitItems: string[];
}

export function coverageOf(belief: LeadershipBeliefState, theme: Theme): CoverageInfo {
  const has = (x: { themes: Theme[] }) => x.themes.includes(theme);
  const explicit = [...belief.knownRisks, ...belief.knownOpportunities].filter(has);
  const expected = [...belief.expectedReactions.filter(has).map((e) => ({ text: e.expectation, sourceIds: e.sourceIds })), ...belief.assumptions.filter((a) => has(a) && a.stance === "expected").map((a) => ({ text: a.statement, sourceIds: a.sourceIds }))];
  const open = [...belief.openQuestions, ...belief.disagreements].filter(has);
  const benign = belief.assumptions.filter((a) => has(a) && a.stance !== "expected");
  const considered = belief.exploredInsights.some((x) => x.themes.includes(theme) && x.feedback === "already_considered");
  const refs = [...new Set([...explicit, ...expected, ...open, ...benign].flatMap((x) => x.sourceIds))];
  const explicitItems = [...explicit.map((x) => x.text), ...expected.map((x) => x.text)];
  let coverage: Coverage;
  if (benign.length && !explicit.length) coverage = "assumed_fine";
  else if (open.length) coverage = "discussed_unresolved";
  else if (explicit.length || expected.length || considered) coverage = "explicit";
  else coverage = "not_addressed";
  return { coverage, refs, benignAssumptions: benign.map((a) => ({ id: a.id, statement: a.statement, sourceIds: a.sourceIds })), explicitItems };
}

// ---------------------------------------------------------------------------
// §10 Exploration brief (before simulation)
// ---------------------------------------------------------------------------

const ALL_THEMES: Theme[] = ["competitive_price", "competitive_escalation", "customer_response", "resource_strain", "capital", "supplier_dependency", "regulatory", "demand_upside"];

const THEME_ACTOR_TYPES: Partial<Record<Theme, string[]>> = {
  competitive_price: ["competitor"],
  competitive_escalation: ["competitor"],
  customer_response: ["customer"],
  resource_strain: ["internal"],
  capital: ["internal"],
  supplier_dependency: ["partner"],
  regulatory: ["regulator", "public"],
};

export function explorationBrief(belief: LeadershipBeliefState, state: WorldState, move: Move): ExplorationBrief {
  const cov = ALL_THEMES.map((t) => ({ t, c: coverageOf(belief, t) }));
  const focus = cov.filter((x) => x.c.coverage === "assumed_fine" || x.c.coverage === "not_addressed" || x.c.coverage === "discussed_unresolved").map((x) => x.t).filter((t) => t !== "demand_upside");
  const assumptionsToStressTest = [...new Map(cov.flatMap((x) => x.c.benignAssumptions.map((a) => [a.id, { assumptionId: a.id, statement: a.statement }] as const))).values()];
  const potentialBlindSpots = cov
    .filter((x) => x.c.coverage === "not_addressed" && x.t !== "demand_upside")
    .map((x) => `${upper(THEME_LABEL[x.t])} does not appear to have been addressed in the available leadership records.`);
  const priorityQuestions = [
    ...assumptionsToStressTest.slice(0, 3).map((a) => `Does "${stripDot(a.statement)}" still hold after "${move.title}"?`),
    ...cov.filter((x) => x.c.coverage === "discussed_unresolved").map((x) => `What are the second-order consequences of ${THEME_LABEL[x.t]}?`),
  ].slice(0, 4);
  const types = new Set(focus.flatMap((t) => THEME_ACTOR_TYPES[t] ?? []));
  const suggestedActors = Object.values(state.actors).filter((a) => types.has(a.type)).map((a) => a.id).slice(0, 6);
  return {
    priorityQuestions,
    assumptionsToStressTest,
    potentialBlindSpots,
    evidenceRefs: [...new Set(cov.flatMap((x) => x.c.refs))],
    suggestedActors,
    openExplorationRequired: true,
    focusThemes: focus,
  };
}

// ---------------------------------------------------------------------------
// §11 Analysis + §13 insights
// ---------------------------------------------------------------------------

function classify(c: CoverageInfo, bad: boolean, secondOrder: boolean): InsightClass {
  if (!bad) return c.coverage === "explicit" ? "already_understood" : "new_opportunity";
  switch (c.coverage) {
    case "assumed_fine":
      return "assumption_challenge";
    case "not_addressed":
      return "potential_blind_spot";
    case "discussed_unresolved":
      return "underexplored";
    case "explicit":
      return secondOrder ? "underexplored" : "already_understood";
    default:
      return "uncertain";
  }
}

const GAP_BY_CLASS: Record<InsightClass, Ordinal> = {
  already_understood: "low",
  underexplored: "medium",
  potential_blind_spot: "high",
  assumption_challenge: "high",
  new_opportunity: "high",
  uncertain: "medium",
};

interface Themed {
  c: LearningCandidate;
  themes: Theme[];
  plausibility: Ordinal;
  impact: Ordinal;
  bad: boolean;
}

function themedCandidates(cands: LearningCandidate[], state: WorldState): Themed[] {
  const total = cands.reduce((n, c) => n + c.weight, 0) || 1;
  const harms = cands.map(harm);
  const maxAbs = Math.max(1, ...harms.map(Math.abs));
  return cands.map((c, i) => {
    const share = c.weight / total;
    const h = harms[i];
    const themes = candidateThemes(c, state);
    const strain = themes.includes("resource_strain") && themes.some((t) => t.startsWith("competitive"));
    const impactX = Math.abs(h) / maxAbs + (strain ? 0.3 : 0);
    return {
      c,
      themes,
      plausibility: share >= 0.18 ? "high" : share >= 0.04 ? "medium" : "low",
      impact: impactX >= 0.6 ? "high" : impactX >= 0.25 ? "medium" : "low",
      bad: h > 0,
    };
  });
}

const upper = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const stripDot = (s: string) => s.replace(/[.\s]+$/, "");

function priorityName(game: GameContext): string | undefined {
  const p = [...(game.company.internalPriorities ?? [])].sort((a, b) => (b.managementLoad?.value ?? 0) - (a.managementLoad?.value ?? 0))[0];
  return p?.title;
}

const RESPONSES: Record<Theme, string[]> = {
  competitive_price: ["Decide in advance which lines to price-match and which to defend with service", "Model the margin floor for a sustained price response"],
  competitive_escalation: ["Prepare a counter-campaign budget behind a trigger", "Differentiate on services the incumbents do not offer"],
  customer_response: ["Run a trial-focused launch offer in the first cluster", "Track repeat purchase rate before opening more stores"],
  resource_strain: ["Limit the initial rollout", "Ring-fence resources allocated to existing priorities", "Hire local country management", "Stage-gate further investment"],
  capital: ["Put further capex behind stage gates", "Secure a financing line before the second wave of openings"],
  supplier_dependency: ["Secure alternative suppliers or third-party logistics", "Negotiate supply terms before launch"],
  regulatory: ["Map permits and collective-agreement obligations early", "Prepare public messaging on local jobs"],
  demand_upside: ["Prepare capacity to scale if early demand outperforms", "Capture the upside with a faster second wave behind a signal"],
};

const SIGNALS: Record<Theme, string[]> = {
  competitive_price: ["Incumbent price index on overlapping lines", "Promotions frequency of the market leader"],
  competitive_escalation: ["Competitor store openings near our sites", "Competitor marketing spend and loyalty launches"],
  customer_response: ["Footfall and conversion in the first stores", "Repeat purchase rate"],
  resource_strain: ["Home-market rollout pace versus plan", "Management load and shared DC utilisation"],
  capital: ["Quarterly cash versus the financing gate", "Capex committed versus envelope"],
  supplier_dependency: ["Supplier delivery times and terms", "DC capacity utilisation"],
  regulatory: ["Regulatory consultations and union statements", "Media sentiment"],
  demand_upside: ["Store revenue versus ramp-up plan", "Online orders from the new market"],
};

function insightFor(theme: Theme, group: Themed[], belief: LeadershipBeliefState, game: GameContext, state: WorldState, idx: number): StrategicInsight {
  const cov = coverageOf(belief, theme);
  // Risk themes are risks by nature; upside themes are opportunities (§11).
  const bad = theme === "demand_upside" ? false : theme === "customer_response" ? group.filter((g) => g.bad).length >= group.length / 2 : true;
  const secondOrder = group.some((g) => g.themes.length >= 3 || (g.themes.includes("resource_strain") && g.themes.some((x) => x.startsWith("competitive"))));
  const cls = classify(cov, bad, secondOrder);
  const best = [...group].sort((a, b) => ORD[b.impact] - ORD[a.impact] || ORD[b.plausibility] - ORD[a.plausibility])[0];
  const chain = [best.c.world.causalTimeline[0]?.action ?? "Strategic decision", ...best.c.world.reactions.filter((r) => r.action !== "ignore").slice(0, 3).map((r) => (r.title.includes(":") ? r.title : `${r.actorName}: ${r.title}`))];
  const prio = priorityName(game);
  if (theme === "resource_strain") chain.push(prio ? `Resources diverted from ${prio}` : "Resources diverted from existing priorities");
  const context = (() => {
    switch (cov.coverage) {
      case "assumed_fine":
        return `The leadership records state: "${stripDot(cov.benignAssumptions[0].statement)}" (${cov.benignAssumptions[0].sourceIds.join(", ")}). This future challenges that assumption.`;
      case "not_addressed":
        return `${upper(THEME_LABEL[theme])} does not appear to have been addressed in the available leadership records. This is not evidence that leadership has overlooked it.`;
      case "discussed_unresolved":
        return `Leadership has discussed this but left it unresolved (${cov.refs.join(", ")}). The simulation shows how it could play out.`;
      default:
        return `Leadership already expects this (${cov.explicitItems.slice(0, 2).join("; ")}).${secondOrder ? " The simulation adds a second-order consequence not covered in the records." : ""}`;
    }
  })();
  const ql: Record<Theme, string> = {
    competitive_price: "How deep and how long a competitor price response can the entry absorb before the business case breaks?",
    competitive_escalation: "Which competitor escalation would force a change in rollout pace or positioning?",
    customer_response: "What trial and repeat rates are needed for the first stores to reach break-even on plan?",
    resource_strain: `At what level of capital commitment, management capacity or launch underperformance would the entry begin to compromise ${prio ?? "existing growth commitments"}?`,
    capital: "Which stage gate should release further investment, and what happens if it is missed?",
    supplier_dependency: "Which supply or logistics dependency would stall the entry first?",
    regulatory: "Which regulatory or public reaction would change the timing or form of entry?",
    demand_upside: "What early signal would justify accelerating the rollout, and are capacity and capital ready for it?",
  };
  return {
    id: `ins-${state.meta.round}-${theme}`,
    title: theme === "resource_strain" && secondOrder ? "Hidden dependency: the entry competes with existing priorities for the same resources" : `${upper(THEME_LABEL[theme])}`,
    description:
      theme === "resource_strain" && secondOrder
        ? `The most important vulnerability may not be the competitive environment itself, but the interaction between the entry's resource needs and ${prio ?? "existing growth commitments"}.`
        : `${group.length} of ${idx} candidate futures involve ${THEME_LABEL[theme]}.`,
    classification: cls,
    themes: [theme],
    causalChain: chain,
    relatedWorldIds: group.map((g) => g.c.world.id),
    challengedAssumptionIds: cls === "assumption_challenge" ? cov.benignAssumptions.map((a) => a.id) : [],
    leadershipEvidenceRefs: cov.refs,
    simulationEvidenceRefs: group.flatMap((g) => g.c.world.causalTimeline.slice(1, 3).map((s) => s.id)),
    strategicImpact: best.impact,
    plausibility: best.plausibility,
    decisionRelevance: ["resource_strain", "capital"].includes(theme) ? "Could change the scale, pace and safeguards of the entry decision." : "Could change pricing, positioning or the contingency plan.",
    uncertainty: "Simulated development built from agent-proposed reactions and the state model; qualitative plausibility, not a forecast.",
    suggestedResearchQuestion: ql[theme],
    potentialResponses: RESPONSES[theme],
    signalsToWatch: SIGNALS[theme],
    leadershipContext: context,
    headline: headlineFor(theme, cls),
  };
}

/** §11: findings across all candidates, compared against the belief state. Repeated insights lose value (§15). */
export function analyzeCandidates(cands: LearningCandidate[], belief: LeadershipBeliefState, game: GameContext, state: WorldState): { insights: StrategicInsight[]; themed: Themed[] } {
  const themed = themedCandidates(cands, state);
  const themes = [...new Set(themed.flatMap((t) => t.themes))];
  const insights = themes.map((t) => insightFor(t, themed.filter((x) => x.themes.includes(t)), belief, game, state, cands.length));
  const rank = (i: StrategicInsight) => {
    const seen = belief.exploredInsights.find((x) => x.insightId === i.id || x.themes.every((t) => i.themes.includes(t)));
    const repeat = seen ? (seen.feedback === "already_considered" ? 2 : seen.timesShown > 0 ? 1 : 0) : 0;
    return ORD[GAP_BY_CLASS[i.classification]] * 2 + ORD[i.strategicImpact] + ORD[i.plausibility] * 0.5 - repeat * 1.5;
  };
  insights.sort((a, b) => rank(b) - rank(a));
  return { insights, themed };
}

// ---------------------------------------------------------------------------
// PROMPT_UPDATE_3 §11–12: plain-language world titles and insight headlines (deterministic naming rules)
// ---------------------------------------------------------------------------

const WORLD_TITLE: Record<Theme, (prio?: string) => string> = {
  competitive_price: () => "Price war",
  competitive_escalation: () => "Incumbents fight back",
  customer_response: () => "Slow customer uptake",
  resource_strain: (p) => (p ? `${p} slows down` : "Existing priorities slow down"),
  capital: () => "Cash under pressure",
  supplier_dependency: () => "Supply chain strain",
  regulatory: () => "Public and regulatory pushback",
  demand_upside: () => "Customers come faster than planned",
};

const WORLD_CONSEQUENCE: Record<Theme, (prio?: string) => string> = {
  competitive_price: () => "Margins come under pressure as competitors cut prices.",
  competitive_escalation: () => "Competitors answer with campaigns, loyalty offers or stores of their own.",
  customer_response: () => "Customers are slower to try the new stores than planned.",
  resource_strain: (p) => `The entry needs more management time, logistics or capital than planned${p ? `, pulling resources from ${p}` : ""}.`,
  capital: () => "Cash runs down faster than planned and the financing gate comes closer.",
  supplier_dependency: () => "A supplier or logistics dependency limits how fast the entry can go.",
  regulatory: () => "Lobbying, permits or public opinion slow the entry down.",
  demand_upside: () => "Early demand is stronger than planned, creating room to scale.",
};

export function strategicTitle(themes: Theme[], bad: boolean, game: GameContext): string {
  const prio = priorityName(game);
  // The title always names the future's main mechanism, so it matches its one-line summary.
  void bad;
  return themes.length ? WORLD_TITLE[themes[0]](prio) : "Controlled market entry";
}

export function worldConsequence(themes: Theme[], game: GameContext): string {
  return themes.length ? WORLD_CONSEQUENCE[themes[0]](priorityName(game)) : "The entry develops without significant escalation, allowing gradual expansion.";
}

function headlineFor(theme: Theme, cls: InsightClass): string {
  if (cls === "already_understood") return "This one you already expected.";
  const H: Record<Theme, string> = {
    resource_strain: "Your biggest risk may not be in the new market.",
    competitive_price: "The calm first year may not happen: prices could be contested.",
    competitive_escalation: "Competitors may fight back harder than your plan assumes.",
    customer_response: "Customers may not switch as fast as planned.",
    capital: "Cash may run short before the entry proves itself.",
    supplier_dependency: "A supply dependency could stall the entry.",
    regulatory: "Public and regulatory pushback could change the timing.",
    demand_upside: "There may be more upside than your plan prepares for.",
  };
  return H[theme];
}

// ---------------------------------------------------------------------------
// §12 selection (adaptive) + §21 baseline
// ---------------------------------------------------------------------------

function valueOf(t: Themed, belief: LeadershipBeliefState, insights: StrategicInsight[], chosenThemes: Set<Theme>): InformationValue {
  const own = insights.filter((i) => i.relatedWorldIds.includes(t.c.world.id));
  const repeatPenalty = (i: StrategicInsight) => {
    const seen = belief.exploredInsights.find((x) => x.themes.some((th) => i.themes.includes(th)));
    return seen?.feedback === "already_considered" ? 2 : seen && seen.timesShown > 0 ? 1 : 0;
  };
  // Gap weighted by how central each theme is to this future (first theme = most salient).
  const W = [1, 0.25, 0.1];
  let num = 0;
  let den = 0;
  t.themes.forEach((th, k) => {
    const ins = own.find((i) => i.themes.includes(th));
    if (!ins) return;
    num += W[k] * Math.max(1, ORD[GAP_BY_CLASS[ins.classification]] - repeatPenalty(ins));
    den += W[k];
  });
  const gap = den ? num / den : 1;
  // PROMPT_UPDATE_3 §13: a world whose main lesson is already selected adds little marginal learning.
  const fresh = t.themes[0] && chosenThemes.has(t.themes[0]) ? 0 : t.themes.filter((x) => !chosenThemes.has(x)).length;
  // Decision relevance for *this* team: a decision-scale theme only counts fully when it is also a gap.
  const scale = t.themes.some((x) => x === "resource_strain" || x === "capital");
  const decision = gap >= 2.5 && ORD[t.impact] >= 2 ? 3 : scale || t.themes.length ? 2 : 1;
  const evidence = t.c.world.reactions.some((r) => r.evidence.some((e) => e.kind === "data" || e.kind === "analogy")) ? 3 : t.c.world.reactions.length ? 2 : 1;
  return {
    plausibility: t.plausibility,
    strategicImpact: t.impact,
    knowledgeGap: ordOf(gap),
    decisionRelevance: ordOf(decision),
    actionability: ordOf(t.themes.length && ORD[t.impact] >= 2 ? 3 : 2),
    marginalDiversity: ordOf(fresh >= 2 ? 3 : fresh === 1 ? 2 : 1),
    evidenceQuality: ordOf(evidence),
  };
}

const adaptiveScore = (v: InformationValue) =>
  ORD[v.plausibility] * 1 + ORD[v.strategicImpact] * 1.5 + ORD[v.knowledgeGap] * 2.5 + ORD[v.decisionRelevance] * 2 + ORD[v.actionability] + ORD[v.marginalDiversity] * 1.5 + ORD[v.evidenceQuality] * 0.5;
const baselineScore = (v: InformationValue) => ORD[v.plausibility] * 2 + ORD[v.strategicImpact] * 2 + ORD[v.marginalDiversity] * 1.5;

/** Implausible developments are never picked merely because they are surprising. */
const eligible = (t: Themed) => t.plausibility !== "low" || (t.impact === "high" && t.themes.length > 0);

function pick(themed: Themed[], belief: LeadershipBeliefState, insights: StrategicInsight[], n: number, score: (v: InformationValue) => number) {
  const pool = themed.filter(eligible);
  const chosen: { t: Themed; v: InformationValue }[] = [];
  const chosenThemes = new Set<Theme>();
  // Reference world first: among the plausible candidates, the one most relevant to this team
  // (adaptive) or simply the most plausible one (baseline). Ties: higher construction weight.
  const plausible = pool.filter((t) => t.plausibility !== "low");
  const refPool = plausible.length ? plausible : pool;
  const refScore = (t: Themed) => (score === baselineScore ? 0 : ORD[valueOf(t, belief, insights, new Set()).knowledgeGap]);
  const ref = [...refPool].sort((a, b) => refScore(b) - refScore(a) || ORD[b.plausibility] - ORD[a.plausibility] || b.c.weight - a.c.weight)[0];
  if (ref) {
    chosen.push({ t: ref, v: valueOf(ref, belief, insights, chosenThemes) });
    if (ref.themes[0]) chosenThemes.add(ref.themes[0]);
  }
  while (chosen.length < n) {
    const rest = pool.filter((t) => !chosen.some((c) => c.t === t));
    if (!rest.length) break;
    // §13: a repeated main lesson is a strong penalty (kept only if nothing else is credible).
    const rep = (t: Themed) => (t.themes[0] && chosenThemes.has(t.themes[0]) ? 4 : 0);
    const scored = rest.map((t) => ({ t, v: valueOf(t, belief, insights, chosenThemes) })).sort((a, b) => score(b.v) - rep(b.t) - (score(a.v) - rep(a.t)) || b.t.c.weight - a.t.c.weight);
    chosen.push(scored[0]);
    // Only the main lesson of a selected world counts as "taught" (secondary themes stay explorable).
    if (scored[0].t.themes[0]) chosenThemes.add(scored[0].t.themes[0]);
  }
  return chosen;
}

function whyFor(t: Themed, own: StrategicInsight[], role: SelectedWorld["role"]): string {
  const top = own.find((i) => i.classification !== "already_understood") ?? own[0];
  if (role === "reference") return `A plausible reference development to compare the other futures against. ${top ? top.leadershipContext : ""}`.trim();
  if (!top) return "Adds a distinct development not covered by the other selected futures.";
  const lead: Record<InsightClass, string> = {
    assumption_challenge: "Selected because it challenges a documented leadership assumption.",
    potential_blind_spot: "Selected because it explores an issue not addressed in the available leadership records.",
    underexplored: "Selected because it follows a known issue into consequences the records do not examine.",
    new_opportunity: "Selected because it reveals an opportunity not explored in the records.",
    already_understood: "Already anticipated by leadership; kept for contrast.",
    uncertain: "Selected as an open research question; evidence is limited.",
  };
  return `${lead[top.classification]} ${top.leadershipContext}`;
}


export function nextQuestionFor(insights: StrategicInsight[]): NextQuestion {
  const top = insights.find((i) => i.classification !== "already_understood") ?? insights[0];
  if (!top) return { question: "What would change your mind about this decision?", why: "No strong signal emerged; compare a different decision from the same world.", experiments: [{ title: "Continue without intervention", why: "Baseline for comparison", moveText: "Keep the current plan" }] };
  const theme = top.themes[0];
  const EXP: Record<Theme, { title: string; moveText: string; why?: string }[]> = {
    resource_strain: [
      { title: "Limit the initial rollout", moveText: "Pause expansion after the first stores and delay further openings by 2 quarters", why: "Reduce immediate resource commitments and test whether existing priorities can be protected" },
      { title: "Ring-fence existing priorities", moveText: "Hire a local country manager and add third-party logistics capacity for 4 stores", why: "Give the entry its own management and logistics so it stops drawing on the home organisation" },
      { title: "Online-first entry", moveText: "Enable ecommerce and click_collect and delay store openings by 2 quarters", why: "Test demand with far less capital and management load before committing to stores" },
      { title: "Stage-gate further investment", moveText: "Freeze capex until stores reach break-even and wait for signal", why: "Release more capital only when the first stores prove themselves" },
    ],
    capital: [
      { title: "Stage-gate further investment", moveText: "Freeze capex until stores reach break-even and wait for signal", why: "Release more capital only when the first stores prove themselves" },
      { title: "Secure financing first", moveText: "Raise capital 10M" },
      { title: "Slower rollout", moveText: "Delay openings by 2 quarters" },
    ],
    competitive_price: [
      { title: "Match on key lines only", moveText: "Cut prices 3% and add services 2%", why: "Defend where customers compare prices and protect margin elsewhere" },
      { title: "Hold price, differentiate", moveText: "Add services 3% and increase marketing spend 20%", why: "Test whether service and visibility can win customers without a price war" },
      { title: "Continue without intervention", moveText: "Keep the current plan" },
    ],
    competitive_escalation: [
      { title: "Counter-campaign", moveText: "Run a campaign of 400k for 2 rounds", why: "See whether matching the incumbents' noise keeps awareness growing" },
      { title: "Differentiate on services", moveText: "Add services 3%", why: "Compete on what the incumbents do not offer instead of on their terms" },
      { title: "Continue without intervention", moveText: "Keep the current plan" },
    ],
    customer_response: [
      { title: "Trial-focused launch", moveText: "Promotion 5% for 2 rounds and increase marketing spend 20%" },
      { title: "Online-first", moveText: "Enable ecommerce and click_collect" },
      { title: "Continue without intervention", moveText: "Keep the current plan" },
    ],
    supplier_dependency: [
      { title: "Add logistics capacity", moveText: "Add third-party logistics capacity for 4 stores" },
      { title: "Supplier deal", moveText: "Supplier deal with 2% gross margin" },
    ],
    regulatory: [
      { title: "Hire local management", moveText: "Hire a local country manager" },
      { title: "Slower rollout", moveText: "Delay openings by 2 quarters" },
    ],
    demand_upside: [
      { title: "Accelerate behind a signal", moveText: "Open 2 stores in the next largest city" },
      { title: "Add online channel", moveText: "Enable ecommerce" },
    ],
  };
  return {
    question: top.suggestedResearchQuestion,
    why: `The critical uncertainty is now ${THEME_LABEL[theme]}. Comparing these decisions from the same world shows how sensitive the outcome is to it. These are experiments to explore, not recommendations.`,
    experiments: EXP[theme].map((e) => ({ ...e, why: e.why ?? `Tests ${THEME_LABEL[theme]}` })),
  };
}

/** The whole Analyst pass after simulation for one leadership profile. */
export function runAnalyst(cands: LearningCandidate[], belief: LeadershipBeliefState, game: GameContext, state: WorldState, move: Move, n = 3): LearningResult {
  const brief = explorationBrief(belief, state, move);
  const { insights, themed } = analyzeCandidates(cands, belief, game, state);
  const adaptive = pick(themed, belief, insights, n, adaptiveScore);
  const base = pick(themed, belief, insights, n, baselineScore);
  // PROMPT_UPDATE_3 §16: show the team's most valuable future first (knowledge gap, then impact);
  // the reference role goes to the most plausible, least team-specific world of the set.
  const ordered = [...adaptive].sort((a, b) => ORD[b.v.knowledgeGap] - ORD[a.v.knowledgeGap] || ORD[b.v.strategicImpact] - ORD[a.v.strategicImpact]);
  const refT = [...adaptive].sort((a, b) => ORD[b.t.plausibility] - ORD[a.t.plausibility] || ORD[a.v.knowledgeGap] - ORD[b.v.knowledgeGap])[0]?.t;
  const selection: SelectedWorld[] = ordered.map(({ t, v }) => {
    const own = insights.filter((x) => x.relatedWorldIds.includes(t.c.world.id));
    const role: SelectedWorld["role"] = t === refT ? "reference" : t.bad ? "risk_or_challenge" : "discovery";
    return { worldId: t.c.world.id, role, value: v, themes: t.themes, whyThisMatters: whyFor(t, own, role), insightIds: own.map((x) => x.id) };
  });
  const adIds = selection.map((s) => s.worldId);
  const baseIds = base.map((b) => b.t.c.world.id);
  const onlyAdaptive = adIds.filter((id) => !baseIds.includes(id));
  const comparison = onlyAdaptive.length
    ? `The adaptive selection replaces ${onlyAdaptive.length} of the generic picks with futures that target this team's documented gaps (${[...new Set(selection.filter((s) => onlyAdaptive.includes(s.worldId)).flatMap((s) => s.themes))].map((t) => THEME_LABEL[t]).join("; ")}).`
    : "The adaptive and generic selections coincide for this team: the most plausible, high-impact futures are also the ones that address its documented gaps.";
  return {
    profileId: belief.profileId,
    brief,
    candidates: themed.map((t) => ({
      worldId: t.c.world.id,
      title: t.c.world.title,
      themes: t.themes,
      plausibility: t.plausibility,
      impact: t.impact,
      strategicTitle: strategicTitle(t.themes, t.bad, game),
      summary: worldConsequence(t.themes, game),
      consequence: t.c.world.reactions.filter((r) => r.action !== "ignore").slice(0, 2).map((r) => r.title).join("; "),
    })),
    insights,
    selection,
    baseline: base.map(({ t }) => ({ worldId: t.c.world.id, reason: `Generic pick: plausibility ${t.plausibility}, impact ${t.impact}` })),
    comparison,
    nextQuestion: nextQuestionFor(insights),
    notes: [
      "Plausibility and impact are qualitative assessments, not calibrated forecasts.",
      "Leadership records are synthetic demonstration data where labelled.",
      "Absence of a topic in the records is treated as 'not addressed', not as ignorance.",
    ],
  };
}

// ---------------------------------------------------------------------------
// §15 learning feedback
// ---------------------------------------------------------------------------

/** Returns an updated belief state; examining a finding is never treated as accepting it. */
export function applyFeedback(belief: LeadershipBeliefState, insight: Pick<StrategicInsight, "id" | "title" | "themes" | "suggestedResearchQuestion">, kind: FeedbackKind | "shown", nodeId?: string): LeadershipBeliefState {
  const b = structuredClone(belief);
  let e = b.exploredInsights.find((x) => x.insightId === insight.id);
  if (!e) {
    e = { insightId: insight.id, themes: insight.themes, title: insight.title, timesShown: 0, ...(nodeId ? { discoveredAtNodeId: nodeId } : {}) };
    b.exploredInsights.push(e);
  }
  if (kind === "shown") e.timesShown++;
  else {
    e.feedback = kind;
    e.timesShown = Math.max(1, e.timesShown);
    if (kind === "needs_investigation" && !b.openQuestions.some((q) => q.text === insight.suggestedResearchQuestion)) {
      b.openQuestions.push({ text: insight.suggestedResearchQuestion, themes: insight.themes, sourceIds: [`session:${insight.id}`] });
    }
  }
  return b;
}
