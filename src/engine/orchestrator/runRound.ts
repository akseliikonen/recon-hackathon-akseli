// Round pipeline (PROMPT §7 as overridden by U4): move → reaction tree (waves of actor agents +
// environment) → N sampled trajectories (pure code) → mechanisms → 3 selected future worlds.
// Hackathon MVP: plain Monte Carlo with deduplicated trajectory signatures instead of beam search
// (recorded in DECISIONS.md). All randomness is keyed by (seed, node, round, …), never by the move,
// so two moves at the same node share their surprise draws (U6 common random numbers).
import { DEFAULTS } from "../config";
import { createRng, type Rng } from "../rng";
import { applyMove, checkFeasibility } from "../model";
import {
  agentRng,
  createAgentRegistry,
  emergentToCandidates,
  runAgent,
  screenReactionEntries,
  toReactionTreeEntries,
  type AgentContext,
} from "../agents";
import { harmScore } from "../agents/defs/redTeam";
import { describeEffects } from "../world/describe";
import { evaluateCondition } from "../world";
import type { LlmClient } from "../llm/client";
import type {
  ActorReaction,
  AgentTraceStep,
  CausalStep,
  Effect,
  FutureWorld,
  GameContext,
  KpiKey,
  Kpis,
  Mechanism,
  Move,
  Plausibility,
  ReactionOption,
  ReactionTree,
  ReactionTreeEntry,
  SurpriseCandidate,
  TrajectoryStats,
  TreeNode,
  WorldState,
} from "../types";
import { runAnalyst } from "../learning/analyst";
import type { LeadershipBeliefState, LearningResult } from "../learning/schemas";
import { LEVER_DEPS, projectHorizon, simulateTrajectory, type RealisedSurprise } from "./simulate";

export interface RoundDeps {
  llm: LlmClient;
  /** Leadership Belief State of the active profile (PROMPT_UPDATE_2 §8); omitted = generic selection. */
  belief?: LeadershipBeliefState;
  /** Worlds shown (default DEFAULTS.worlds = 3). */
  worlds?: number;
  /** Trajectories per decision (default DEFAULTS.trajectories). */
  trajectories?: number;
}

export interface RoundOutput {
  worlds: FutureWorld[];
  mechanisms: Mechanism[];
  trajectoryStats: TrajectoryStats;
  reactionTree: ReactionTree;
  agentTrace: AgentTraceStep[];
  warnings: string[];
  /** All candidate futures the Director built (cached for profile comparisons). */
  candidates: FutureWorld[];
  learning: LearningResult;
}

const STAT_KPIS: KpiKey[] = ["revenueQ", "ebitQ", "cash", "marketSharePct", "nps"];

/** Step 0–1: feasibility + deterministic lever effects. */
export function postMoveState(node: TreeNode, move: Move, game: GameContext): { state: WorldState; warnings: string[] } {
  const feas = checkFeasibility(node.state, move, game, LEVER_DEPS);
  const applied = applyMove(node.state, move, game, LEVER_DEPS);
  return { state: applied.state, warnings: [...new Set([...feas.warnings, ...applied.warnings])] };
}

function systemStep(id: string, round: number, wave: number, summary: string, t: number, phase: AgentTraceStep["phase"] = "UPDATE_WORLD"): AgentTraceStep {
  return { id: `trace-r${round}-sys-${id}`, agentId: id, role: "system", group: "system", wave, phase, startedAt: t, summary, effectsCount: 0, mode: "mock" };
}

/** Steps 2–6: builds the reaction tree with the agent team (≤ ~12 LLM calls in live mode). */
export async function buildReactionTree(node: TreeNode, move: Move, state: WorldState, game: GameContext, deps: RoundDeps) {
  const registry = createAgentRegistry(game, state);
  const trace: AgentTraceStep[] = [];
  const warnings: string[] = [...registry.warnings];
  const waves: ReactionTree["waves"] = [];
  const upstream: ReactionTreeEntry[] = [];
  const activated: string[] = [];
  const base = <I>(input: I, wave = 0): AgentContext<I> => ({ game, state, input, wave, move, nodeId: node.id });

  for (let wave = 0; wave < DEFAULTS.maxWaves; wave++) {
    const act = await runAgent(registry.director.activation, base({ upstream: [...upstream], alreadyActivated: [...activated] }, wave), deps.llm, agentRng(state, "director", wave, node.id));
    trace.push(act.trace);
    warnings.push(...act.warnings);
    const ids = act.output.activations.map((a) => a.actorId).filter((id) => !activated.includes(id)).slice(0, DEFAULTS.maxActorsPerWave);
    if (ids.length === 0) break;
    activated.push(...ids);
    const groups = registry.groupByAgent(ids);
    const runs = await Promise.all(
      groups.map((g) => runAgent(g.agent, base({ actorIds: g.actorIds, upstream: [...upstream] }, wave), deps.llm, agentRng(state, g.agent.id, wave, node.id))),
    );
    let entries: ReactionTreeEntry[] = [];
    runs.forEach((r, i) => {
      trace.push(r.trace);
      warnings.push(...r.warnings);
      entries.push(...toReactionTreeEntries(groups[i].agent, r.output, wave, r.source));
    });
    const screened = screenReactionEntries(state, entries, game, Object.fromEntries(groups.map((g) => [g.agent.id, g.agent.scope])));
    entries = screened.entries;
    for (const rj of screened.rejections) warnings.push(`Director rejected ${rj.actorId}/${rj.optionId}: ${rj.reason}`);
    waves.push({ wave, entries });
    upstream.push(...entries);
    const material = entries.some((e) => e.options.some((o) => o.effects.length > 0));
    if (act.output.stop || !material) break;
  }

  const env = await runAgent(registry.environment, base({ upstream: [...upstream] }), deps.llm, agentRng(state, "environment", 0, node.id));
  trace.push(env.trace);
  warnings.push(...env.warnings);

  const listSurprises: SurpriseCandidate[] = game.industry.surprises
    .filter((s) => !s.seasons || s.seasons.includes(state.environment.season))
    .filter((s) => !s.condition || evaluateCondition(s.condition, state))
    .filter((s) => !(s.oncePerGame && state.eventLog.some((e) => e.type === "surprise" && e.title === s.title)))
    .map((s) => ({ id: `sp-${s.id}`, title: s.title, description: s.description, category: s.category, likelihood: s.chancePerRound.value, effects: s.effects, source: "list" as const, surpriseId: s.id, evidence: s.evidence }));

  const reactionTree: ReactionTree = {
    id: `rt-${node.id}-${move.id}`,
    nodeId: node.id,
    moveId: move.id,
    seed: state.meta.seed,
    waves,
    surprises: [...listSurprises, ...emergentToCandidates(env.output)],
    macroDrift: env.output.macroDrift,
    createdAt: `round-${state.meta.round}`,
  };
  return { reactionTree, trace, warnings, registry };
}

interface Sample {
  key: string;
  reactions: ActorReaction[];
  surprises: RealisedSurprise[];
  surpriseIds: string[];
  weight: number;
  count: number;
  next: WorldState;
  kpis: Kpis;
  harm: number;
  trajectoryIds: string[];
}

function pickWeighted(rng: Rng, options: ReactionOption[]): ReactionOption {
  const total = options.reduce((n, o) => n + Math.max(0.001, o.likelihood), 0);
  let x = rng.next() * total;
  for (const o of options) {
    x -= Math.max(0.001, o.likelihood);
    if (x <= 0) return o;
  }
  return options[options.length - 1];
}

function toReaction(entry: ReactionTreeEntry, o: ReactionOption, state: WorldState): ActorReaction {
  return {
    actorId: entry.actorId,
    actorName: state.actors[entry.actorId]?.name ?? entry.actorId,
    wave: entry.wave,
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

/** Step 2 (pure code): N trajectories; identical signatures are simulated once. */
export function sampleTrajectories(postMove: WorldState, tree: ReactionTree, game: GameContext, n: number, resampleSeed: number | string = 0): Sample[] {
  const bySig = new Map<string, Sample>();
  const baseKpis = postMove.company.kpis;
  for (let i = 0; i < n; i++) {
    // CRN: keyed by the decision point, not the move.
    const rng = createRng(tree.seed, tree.nodeId, postMove.meta.round, "trajectory", resampleSeed, i);
    const taken = new Set<string>();
    const reactions: ActorReaction[] = [];
    let weight = 1;
    for (const w of tree.waves) {
      for (const e of w.entries) {
        const avail = e.options.filter((o) => !o.requires?.length || o.requires.some((r) => taken.has(r)));
        if (!avail.length) continue;
        const o = pickWeighted(rng.fork("actor", e.actorId), avail);
        taken.add(o.id);
        reactions.push(toReaction(e, o, postMove));
        weight *= Math.max(0.001, o.likelihood);
      }
    }
    const srng = createRng(tree.seed, tree.nodeId, postMove.meta.round, "surprise", resampleSeed, i);
    const surprises = tree.surprises.filter((s) => srng.fork(s.id).chance(s.likelihood));
    const key = reactions.map((r) => r.optionId).join("|") + "#" + surprises.map((s) => s.id).join("|");
    const hit = bySig.get(key);
    if (hit) {
      hit.count++;
      hit.trajectoryIds.push(`tr-${i}`);
      continue;
    }
    const realised = surprises.map((s) => ({ id: s.id, title: s.title, effects: s.effects }));
    const sim = simulateTrajectory(postMove, { reactions, surprises: realised, macroDrift: tree.macroDrift }, game);
    const k = sim.inQuarter.company.kpis;
    const kpiDelta: Partial<Kpis> = {};
    for (const key2 of STAT_KPIS) kpiDelta[key2] = k[key2] - baseKpis[key2];
    bySig.set(key, {
      key,
      reactions,
      surprises: realised,
      surpriseIds: surprises.map((s) => s.id),
      weight,
      count: 1,
      next: sim.next,
      kpis: k,
      harm: harmScore({ kpiDelta }),
      trajectoryIds: [`tr-${i}`],
    });
  }
  return [...bySig.values()];
}

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))] : 0;
};

function expand(samples: Sample[]): Sample[] {
  return samples.flatMap((s) => Array.from({ length: s.count }, () => s));
}

export function trajectoryStats(samples: Sample[], n: number, seed: number | string, currency = ""): TrajectoryStats {
  const all = expand(samples);
  const kpis = STAT_KPIS.map((kpi) => {
    const xs = all.map((s) => s.kpis[kpi]);
    return { kpi, mean: xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length), p5: quantile(xs, 0.05), p50: quantile(xs, 0.5), p95: quantile(xs, 0.95), min: Math.min(...xs), max: Math.max(...xs) };
  });
  const ebits = all.map((s) => s.kpis.ebitQ);
  const lo = quantile(ebits, 1 / 3);
  const hi = quantile(ebits, 2 / 3);
  const band = (f: (x: number) => boolean) => ebits.filter(f).length / Math.max(1, ebits.length);
  void currency;
  const optCount = new Map<string, { actorId: string; optionId: string; c: number }>();
  const spCount = new Map<string, number>();
  for (const s of all) {
    for (const r of s.reactions) {
      const k = `${r.actorId}/${r.optionId}`;
      const v = optCount.get(k) ?? { actorId: r.actorId, optionId: r.optionId, c: 0 };
      v.c++;
      optCount.set(k, v);
    }
    for (const id of s.surpriseIds) spCount.set(id, (spCount.get(id) ?? 0) + 1);
  }
  return {
    n,
    kept: samples.length,
    beamWidth: DEFAULTS.beamWidth,
    depth: DEFAULTS.beamDepth,
    seed,
    clusters: Math.min(3, samples.length),
    kpis,
    distribution: [
      {
        kpi: "ebitQ",
        bands: [
          { label: "lower third", share: band((x) => x <= lo), max: lo },
          { label: "middle", share: band((x) => x > lo && x <= hi), min: lo, max: hi },
          { label: "upper third", share: band((x) => x > hi), min: hi },
        ],
      },
    ],
    optionFrequencies: [...optCount.values()].map((v) => ({ actorId: v.actorId, optionId: v.optionId, share: v.c / Math.max(1, all.length) })),
    surpriseFrequencies: [...spCount.entries()].map(([surpriseId, c]) => ({ surpriseId, share: c / Math.max(1, all.length) })),
  };
}

/** Step 3 (deterministic): options/surprises whose presence moves the outcome the most. */
export function discoverMechanisms(samples: Sample[], tree: ReactionTree): Mechanism[] {
  const all = expand(samples);
  const total = all.length || 1;
  const feats = new Map<string, { label: string; kind: "option" | "surprise" }>();
  for (const w of tree.waves) for (const e of w.entries) for (const o of e.options) feats.set(o.id, { label: o.title, kind: "option" });
  for (const s of tree.surprises) feats.set(s.id, { label: s.title, kind: "surprise" });
  const has = (s: Sample, id: string) => s.surpriseIds.includes(id) || s.reactions.some((r) => r.optionId === id);
  const scored = [...feats.entries()]
    .map(([id, f]) => {
      const inn = all.filter((s) => has(s, id));
      const out = all.filter((s) => !has(s, id));
      if (inn.length < total * 0.05 || out.length === 0) return undefined;
      const mean = (xs: Sample[], k: (s: Sample) => number) => xs.reduce((a, s) => a + k(s), 0) / xs.length;
      const dHarm = mean(inn, (s) => s.harm) - mean(out, (s) => s.harm);
      const dEbit = mean(inn, (s) => s.kpis.ebitQ) - mean(out, (s) => s.kpis.ebitQ);
      const dShare = mean(inn, (s) => s.kpis.marketSharePct) - mean(out, (s) => s.kpis.marketSharePct);
      return { id, f, freq: inn.length / total, dHarm, dEbit, dShare, ids: [...new Set(inn.flatMap((s) => s.trajectoryIds))].slice(0, 20) };
    })
    .filter((x): x is NonNullable<typeof x> => !!x && Math.abs(x.dHarm) > 1e-6)
    .sort((a, b) => Math.abs(b.dHarm) * b.freq - Math.abs(a.dHarm) * a.freq)
    .slice(0, 4);
  return scored.map((x, i) => {
    const bad = x.dHarm > 0;
    const chain = [x.f.label, x.dShare >= 0 ? "market share holds or rises" : "market share falls", x.dEbit >= 0 ? "quarterly EBIT improves" : "quarterly EBIT weakens"];
    return {
      id: `mech-${tree.nodeId}-${i + 1}`,
      title: `${x.f.label} ${bad ? "drives downside" : "opens upside"}`,
      chain,
      frequency: Math.round(x.freq * 1000) / 1000,
      affectedKpis: ["ebitQ", "marketSharePct"],
      evidence: [{ kind: "assumption", ref: "simulation", confidence: "assumption", note: `Difference in mean outcome with vs without, across sampled trajectories` }],
      kind: bad ? "risk" : "opportunity",
      description: `Appears in ${Math.round(x.freq * 100)}% of simulated trajectories; with it, quarterly EBIT differs by ${Math.round(x.dEbit).toLocaleString("en")} on average.`,
      trajectoryIds: x.ids,
    } as Mechanism;
  });
}

const plausibilityOf = (share: number): Plausibility => (share >= 0.35 ? "high" : share >= 0.15 ? "medium" : "low");

function causalTimelineOf(sample: Sample, move: Move, round: number): CausalStep[] {
  const steps: CausalStep[] = [
    { id: `cs-${round}-0`, order: 0, round, actorId: "player", action: move.title, why: move.rationale || "Leadership decision", changed: [], eventIds: [], evidence: [] },
  ];
  sample.reactions.forEach((r, i) =>
    steps.push({ id: `cs-${round}-${i + 1}`, order: i + 1, round, wave: r.wave, actorId: r.actorId, action: r.title, why: r.rationale, changed: r.effects.length ? [describeEffects(r.effects)] : [], effects: r.effects, eventIds: [], evidence: r.evidence }),
  );
  sample.surprises.forEach((s, i) =>
    steps.push({ id: `cs-${round}-s${i}`, order: steps.length, round, actorId: "surprise", action: s.title, why: "Surprise drawn in the simulation", changed: s.effects.length ? [describeEffects(s.effects)] : [], effects: s.effects, eventIds: [], evidence: [] }),
  );
  return steps;
}

/** The two most salient reactions (most effects; ties by actor id), from different actors. */
function salientPair(rs: readonly ActorReaction[]): ActorReaction[] {
  const sorted = rs.filter((x) => x.action !== "ignore" && x.reactionType !== "internal_gate").sort((a, b) => b.effects.length - a.effects.length || a.actorId.localeCompare(b.actorId));
  const first = sorted[0];
  const second = sorted.find((x) => x.actorId !== first?.actorId);
  return [first, second].filter((x): x is ActorReaction => !!x);
}

/**
 * Step 4 (PROMPT_UPDATE_2 §3.2): the Director's 5–8 meaningfully different candidate futures.
 * Distinct trajectories are ranked by how often the construction produced them and spread over
 * the outcome range (most common, worst, best, quantiles), so risk and upside are both present.
 */
export function buildCandidates(samples: Sample[], postMove: WorldState, move: Move, mechanisms: Mechanism[], previous: FutureWorld[] = [], macroDrift: readonly Effect[] = [], max = 8): { worlds: FutureWorld[]; weights: Record<string, number> } {
  const prevKeys = new Set(previous.map((w) => w.representativeTrajectoryId));
  const all = expand(samples);
  const credible = samples.filter((s) => s.count / Math.max(1, all.length) >= 0.02);
  const pool = (credible.length >= 3 ? credible : samples).filter((s) => !prevKeys.has(s.key));
  const src = pool.length ? pool : samples;
  const byHarm = [...src].sort((a, b) => a.harm - b.harm);
  const byCount = [...src].sort((a, b) => b.count - a.count);
  const picks: Sample[] = [];
  // Meaningfully different = a different pair of most salient reactions (not just a different minor detail).
  const sig = (s: Sample) => salientPair(s.reactions).map((x) => `${x.actorId}:${x.reactionType}`).sort().join("+") + "#" + s.surpriseIds.join("+");
  const sigs = new Set<string>();
  const add = (s: Sample | undefined) => {
    if (!s || picks.includes(s) || picks.length >= max || sigs.has(sig(s))) return;
    sigs.add(sig(s));
    picks.push(s);
  };
  add(byCount[0]);
  add(byHarm[byHarm.length - 1]);
  add(byHarm[0]);
  for (const q of [0.25, 0.5, 0.75]) add(byHarm[Math.floor(q * (byHarm.length - 1))]);
  for (const s of byCount) add(s);
  // Weight = how often the construction produced this kind of development (same salient pair).
  const groupCount = new Map<string, number>();
  for (const x of samples) groupCount.set(sig(x), (groupCount.get(sig(x)) ?? 0) + x.count);
  const counts = picks.map((p) => groupCount.get(sig(p)) ?? p.count);
  const round = postMove.meta.round;
  const kp = postMove.company.kpis;
  const weights: Record<string, number> = {};
  const usedTitles = new Set<string>();
  const worlds = picks.map((s, i) => {
    const share = counts[i] / Math.max(1, all.length);
    const k = s.kpis;
    const kpiPreview: Partial<Kpis> = { revenueQ: k.revenueQ, ebitQ: k.ebitQ, cash: k.cash, marketSharePct: k.marketSharePct, nps: k.nps, awareness: k.awareness, grossMarginPct: k.grossMarginPct, storesOpen: k.storesOpen, homeMarketStrain: k.homeMarketStrain };
    const mechIds = mechanisms.filter((m) => s.trajectoryIds.some((t) => m.trajectoryIds?.includes(t))).map((m) => m.id);
    const [lead, second] = salientPair(s.reactions);
    // Distinct titles: add the next most salient reaction (or the surprise) when two futures share a lead pair.
    let title = lead ? `${lead.title}${second ? ` · ${second.title}` : ""}` : "Quiet quarter";
    if (usedTitles.has(title)) {
      const extra = s.surprises[0]?.title ?? s.reactions.filter((x) => x.action !== "ignore" && x !== lead && x !== second).sort((a, b) => b.effects.length - a.effects.length)[0]?.title;
      title = extra ? `${title} · ${extra}` : `${title} (variant ${i + 1})`;
    }
    usedTitles.add(title);
    const id = `w-r${round}-${move.id}-c${i}-${(previous.length + 1)}`.replace(/[^A-Za-z0-9_-]/g, "");
    weights[id] = s.count;
    return {
      id,
      kind: "other",
      title,
      narrative: s.reactions.filter((x) => x.action !== "ignore").map((x) => `${x.actorName}: ${x.title}.`).join(" ") + (s.surprises.length ? ` Surprise: ${s.surprises.map((x) => x.title).join(", ")}.` : ""),
      simShare: Math.round(share * 1000) / 1000,
      plausibility: plausibilityOf(share),
      estimatedLikelihood: share,
      trajectoryIds: s.trajectoryIds.slice(0, 50),
      effects: [...s.surprises.flatMap((x) => x.effects.map((e) => ({ ...e, source: `surprise:${x.id}` }))), ...macroDrift.map((e) => ({ ...e, source: "macro" }))],
      reactions: s.reactions,
      causalTimeline: causalTimelineOf(s, move, round),
      mechanismIds: mechIds,
      kpiPreview,
      rationale: s.reactions.flatMap((x) => x.evidence).slice(0, 6),
      newOpportunityHints: [],
      isCriticalRisk: false,
      surpriseIds: s.surpriseIds,
      representativeTrajectoryId: s.key,
      assumptions: k.cash < kp.cash && k.cash < 0 ? [{ id: `as-fin-${round}-${i}`, text: "Assumes additional financing is secured if cash goes negative", confidence: "assumption", provenance: "assumption", owner: "model" }] : [],
    } as FutureWorld;
  });
  return { worlds, weights };
}

/** Whole round: reaction tree → sampling → mechanisms → selection → narratives → red team → calibrator. */
export async function runRound(node: TreeNode, move: Move, game: GameContext, deps: RoundDeps): Promise<RoundOutput> {
  const pm = postMoveState(node, move, game);
  const rt = await buildReactionTree(node, move, pm.state, game, deps);
  return futuresFromTree(node, move, pm.state, rt.reactionTree, game, deps, { trace: rt.trace, warnings: [...pm.warnings, ...rt.warnings] });
}

/** "Generate more futures": re-sample the same reaction tree (no actor LLM calls). */
export async function moreFutures(node: TreeNode, move: Move, reactionTree: ReactionTree, game: GameContext, deps: RoundDeps, opts: { resampleSeed?: number | string; previous?: FutureWorld[] } = {}): Promise<RoundOutput> {
  const pm = postMoveState(node, move, game);
  return futuresFromTree(node, move, pm.state, reactionTree, game, deps, { trace: [], warnings: pm.warnings, resampleSeed: opts.resampleSeed ?? 1, previous: opts.previous });
}

async function futuresFromTree(
  node: TreeNode,
  move: Move,
  state: WorldState,
  reactionTree: ReactionTree,
  game: GameContext,
  deps: RoundDeps,
  extra: { trace: AgentTraceStep[]; warnings: string[]; resampleSeed?: number | string; previous?: FutureWorld[] },
): Promise<RoundOutput> {
  const round = state.meta.round;
  const n = deps.trajectories ?? DEFAULTS.trajectories;
  const trace = [...extra.trace];
  const warnings = [...extra.warnings];
  const t0 = 9_000_000 + round * 1000;
  const samples = sampleTrajectories(state, reactionTree, game, n, extra.resampleSeed ?? 0);
  trace.push(systemStep("sampler", round, 3, `Sampled ${n} trajectories (${samples.length} distinct)`, t0));
  const stats = trajectoryStats(samples, n, reactionTree.seed);
  let mechanisms = discoverMechanisms(samples, reactionTree);
  const registry = createAgentRegistry(game, state);
  const ctx = <I>(input: I): AgentContext<I> => ({ game, state, input, move, nodeId: node.id });

  if (mechanisms.length) {
    const pat = await runAgent(registry.director.patterns, ctx({ candidates: mechanisms, trajectories: n }), deps.llm, agentRng(state, "patterns", 0, node.id));
    trace.push(pat.trace);
    warnings.push(...pat.warnings);
    const byId = new Map(pat.output.mechanisms.map((m) => [m.id, m]));
    // Text from the agent, numbers from code.
    mechanisms = mechanisms.map((m) => ({ ...m, title: byId.get(m.id)?.title ?? m.title, description: byId.get(m.id)?.description ?? m.description }));
  }

  const built = buildCandidates(samples, state, move, mechanisms, extra.previous, reactionTree.macroDrift);
  let candidates = built.worlds;
  trace.push(systemStep("director-candidates", round, 3, `Director built ${candidates.length} candidate futures`, t0 + 1));

  const deltaOf = (w: FutureWorld) => Object.fromEntries(Object.entries(w.kpiPreview).map(([k, v]) => [k, (v as number) - (state.company.kpis[k as KpiKey] ?? 0)])) as Partial<Kpis>;
  const narrInput = candidates.map((w) => ({
    worldId: w.id,
    kind: w.kind,
    simShare: w.simShare,
    plausibility: w.plausibility,
    reactions: w.reactions.filter((r) => r.action !== "ignore").map((r) => ({ actorId: r.actorId, actorName: r.actorName, title: r.title, action: r.action })),
    surpriseTitles: reactionTree.surprises.filter((s) => w.surpriseIds?.includes(s.id)).map((s) => s.title),
    mechanismTitles: mechanisms.filter((m) => w.mechanismIds.includes(m.id)).map((m) => m.title),
    kpiDelta: deltaOf(w),
  }));
  const narr = await runAgent(registry.director.narratives, ctx({ worlds: narrInput }), deps.llm, agentRng(state, "narratives", 0, node.id));
  trace.push(narr.trace);
  warnings.push(...narr.warnings);
  candidates = candidates.map((w) => {
    const t = narr.output.worlds.find((x) => x.worldId === w.id);
    // Titles name the actors (code); the narrative text comes from the Director narrative agent.
    return t ? { ...w, narrative: stripNumericLikelihood(t.narrative || w.narrative), newOpportunityHints: t.newOpportunityHints } : w;
  });

  // Analyst reads consequences over a short horizon (decision quarter + 3), vs the decision point.
  const horizon = new Map(candidates.map((w) => {
    const sim = simulateTrajectory(state, { reactions: w.reactions, surprises: (w.surpriseIds ?? []).map((id) => ({ id, title: id, effects: w.effects.filter((e) => e.source === `surprise:${id}`) })), macroDrift: w.effects.filter((e) => e.source === "macro") }, game);
    return [w.id, projectHorizon(sim.next, game, 3).company.kpis] as const;
  }));
  const hDelta = (w: FutureWorld) => horizonDelta(horizon.get(w.id)!, node.state.company.kpis);
  // Strategic Learning layer (PROMPT_UPDATE_2 §9–§12): the AI Analyst picks ~3 futures for this team.
  const belief = deps.belief ?? emptyBelief();
  const catById = new Map(reactionTree.surprises.map((s) => [s.id, s.category]));
  const learning = runAnalyst(
    candidates.map((w) => ({ world: w, kpiDelta: hDelta(w), horizonKpis: horizon.get(w.id), weight: built.weights[w.id] ?? 1, surpriseCategories: (w.surpriseIds ?? []).map((id) => catById.get(id) ?? "other") })),
    belief,
    game,
    state,
    move,
    deps.worlds ?? DEFAULTS.worlds,
  );
  // One qualitative plausibility scale everywhere (the Analyst's), never a frequency (§3.4), and
  // PROMPT_UPDATE_3 §11: a title that names the strategic situation, not the list of actions.
  const meta = new Map(learning.candidates.map((c) => [c.worldId, c] as const));
  const seenTitles = new Map<string, number>();
  candidates = candidates.map((w) => {
    const m = meta.get(w.id);
    let title = m?.strategicTitle ?? w.title;
    const n = (seenTitles.get(title) ?? 0) + 1;
    seenTitles.set(title, n);
    if (n > 1) {
      // Distinguish by the future's second lesson before falling back to a variant number.
      const second = m?.themes[1];
      const QUAL: Record<string, string> = { competitive_price: "amid price cuts", competitive_escalation: "as competitors push back", customer_response: "with slow customer uptake", resource_strain: "while resources are stretched", capital: "with cash running tight", supplier_dependency: "with supply strain", regulatory: "amid public pushback", demand_upside: "with strong early demand" };
      const q = second ? `${title} ${QUAL[second]}` : undefined;
      title = q && !seenTitles.has(q) ? q : `${title} (variant ${n})`;
      seenTitles.set(title, 1);
    }
    return { ...w, title, plausibility: m?.plausibility ?? w.plausibility, narrative: m?.summary ? `${m.summary} ${w.narrative}` : w.narrative };
  });
  learning.candidates = learning.candidates.map((c) => ({ ...c, title: candidates.find((w) => w.id === c.worldId)?.title ?? c.title }));
  const ROLE_KIND = { reference: "baseline", risk_or_challenge: "critical_risk", discovery: "discovery", other: "other" } as const;
  const chosen = deps.belief ? learning.selection.map((s) => ({ id: s.worldId, role: s.role, why: s.whyThisMatters })) : learning.baseline.map((b, i) => ({ id: b.worldId, role: i === 0 ? ("reference" as const) : ("other" as const), why: b.reason }));
  const byIdW = new Map(candidates.map((w) => [w.id, w]));
  let worlds = chosen.map((c) => {
    const w = byIdW.get(c.id)!;
    const kind = c.role === "other" ? (hDelta(w).ebitQ ?? 0) < 0 ? "critical_risk" : "discovery" : ROLE_KIND[c.role];
    return { ...w, kind, isCriticalRisk: kind === "critical_risk", newOpportunityHints: [c.why, ...w.newOpportunityHints] } as FutureWorld;
  });
  if (!worlds.some((w) => w.isCriticalRisk) && worlds.length > 1) {
    const worst = [...worlds].slice(1).sort((a, b) => (hDelta(a).ebitQ ?? 0) - (hDelta(b).ebitQ ?? 0))[0];
    worlds = worlds.map((w) => (w === worst ? { ...w, isCriticalRisk: true } : w));
  }
  trace.push(systemStep("ai-analyst", round, 3, `AI Analyst selected ${worlds.length} of ${candidates.length} futures for ${belief.profileId}; ${learning.insights.length} insights`, t0 + 2));
  return { worlds, mechanisms, trajectoryStats: stats, reactionTree, agentTrace: trace, warnings: [...new Set(warnings)], candidates, learning };
}

/** A belief state with no records (generic baseline when no leadership profile is given). */
export function emptyBelief(profileId = "generic"): LeadershipBeliefState {
  return { profileId, strategicObjectives: [], assumptions: [], expectedReactions: [], knownRisks: [], knownOpportunities: [], openQuestions: [], priorDecisions: [], disagreements: [], exploredInsights: [] };
}

/** Re-runs only the Analyst on a cached candidate pool (PROMPT_UPDATE_2 §20 controlled comparison, §23 caching). */
export function analyzeForProfile(candidates: FutureWorld[], reactionTree: ReactionTree, node: TreeNode, move: Move, game: GameContext, belief: LeadershipBeliefState, n = DEFAULTS.worlds): LearningResult {
  const state = postMoveState(node, move, game).state;
  const catById = new Map(reactionTree.surprises.map((s) => [s.id, s.category]));
  const total = candidates.reduce((a, w) => a + w.simShare, 0) || 1;
  const hz = (w: FutureWorld) => {
    const sim = simulateTrajectory(state, { reactions: w.reactions, surprises: (w.surpriseIds ?? []).map((id) => ({ id, title: id, effects: w.effects.filter((e) => e.source === `surprise:${id}`) })), macroDrift: w.effects.filter((e) => e.source === "macro") }, game);
    return projectHorizon(sim.next, game, 3).company.kpis;
  };
  return runAnalyst(candidates.map((w) => { const h = hz(w); return { world: w, kpiDelta: horizonDelta(h, node.state.company.kpis), horizonKpis: h, weight: w.simShare / total, surpriseCategories: (w.surpriseIds ?? []).map((id) => catById.get(id) ?? "other") }; }), belief, game, state, move, n);
}

function horizonDelta(h: Kpis, base: Kpis): Partial<Kpis> {
  const out: Partial<Kpis> = {};
  for (const k of Object.keys(h) as KpiKey[]) out[k] = h[k] - base[k];
  return out;
}

/** PROMPT_UPDATE_2 §3.4/§19.6: drop sentences that quote synthetic frequencies or percentages. */
export function stripNumericLikelihood(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((x) => !/\d+(\.\d+)?\s?%|simulated trajectories|probabilit/i.test(x))
    .join(" ")
    .trim();
}
