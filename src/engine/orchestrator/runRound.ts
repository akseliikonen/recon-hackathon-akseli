// Round pipeline (PROMPT §7 as overridden by U4): move → reaction tree (waves of actor agents +
// environment) → N sampled trajectories (pure code) → mechanisms → 3 selected future worlds.
// Hackathon MVP: plain Monte Carlo with deduplicated trajectory signatures instead of beam search
// (recorded in DECISIONS.md). All randomness is keyed by (seed, node, round, …), never by the move,
// so two moves at the same node share their surprise draws (U6 common random numbers).
import { DEFAULTS } from "../config";
import { createRng, type Rng } from "../rng";
import { applyMove, calibrate, checkFeasibility } from "../model";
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
import { LEVER_DEPS, simulateTrajectory, type RealisedSurprise } from "./simulate";

export interface RoundDeps {
  llm: LlmClient;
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

/** Step 4: Baseline (typical), Critical Risk (credible bad), Discovery (credible upside). */
export function selectWorlds(samples: Sample[], postMove: WorldState, move: Move, mechanisms: Mechanism[], previous: FutureWorld[] = [], macroDrift: readonly import("../types").Effect[] = []): FutureWorld[] {
  const all = expand(samples);
  const harms = all.map((s) => s.harm);
  const median = quantile(harms, 0.5);
  const credible = samples.filter((s) => s.count / all.length >= 0.02);
  const pool = credible.length >= 3 ? credible : samples;
  const prevKeys = new Set(previous.map((w) => w.representativeTrajectoryId));
  const fresh = (s: Sample) => !prevKeys.has(s.key);
  const byCountNearMedian = [...pool].sort((a, b) => Math.abs(a.harm - median) - Math.abs(b.harm - median) || b.count - a.count);
  const baseline = byCountNearMedian.find(fresh) ?? byCountNearMedian[0];
  const worst = [...pool].sort((a, b) => b.harm - a.harm).find((s) => s !== baseline && fresh(s)) ?? [...pool].sort((a, b) => b.harm - a.harm)[0];
  const best = [...pool].sort((a, b) => a.harm - b.harm).find((s) => s !== baseline && s !== worst && fresh(s)) ?? [...pool].sort((a, b) => a.harm - b.harm).find((s) => s !== baseline && s !== worst) ?? baseline;
  const cand: { kind: FutureWorld["kind"]; s: Sample }[] = [
    { kind: "baseline", s: baseline },
    { kind: "critical_risk", s: worst },
    { kind: "discovery", s: best },
  ];
  const reps = cand.filter((r, i, arr) => arr.findIndex((x) => x.s === r.s) === i);

  // Each trajectory counts towards the nearest representative (by harm), so shares sum to 1.
  const counts = reps.map(() => 0);
  for (const s of samples) {
    let bi = 0;
    reps.forEach((r, i) => {
      if (Math.abs(r.s.harm - s.harm) < Math.abs(reps[bi].s.harm - s.harm)) bi = i;
    });
    counts[bi] += s.count;
  }
  const round = postMove.meta.round;
  const kp = postMove.company.kpis;
  return reps.map((r, i) => {
    const share = counts[i] / Math.max(1, all.length);
    const k = r.s.kpis;
    const kpiPreview: Partial<Kpis> = { revenueQ: k.revenueQ, ebitQ: k.ebitQ, cash: k.cash, marketSharePct: k.marketSharePct, nps: k.nps, awareness: k.awareness, grossMarginPct: k.grossMarginPct, storesOpen: k.storesOpen };
    const mechIds = mechanisms.filter((m) => r.s.trajectoryIds.some((t) => m.trajectoryIds?.includes(t))).map((m) => m.id);
    const lead = r.s.reactions.find((x) => x.effects.length) ?? r.s.reactions[0];
    return {
      id: `w-${round}-${move.id}-${r.kind}-${r.s.key.length}-${i}`.replace(/[^A-Za-z0-9_-]/g, ""),
      kind: r.kind,
      title: lead ? `${lead.actorName}: ${lead.title}` : "Quiet quarter",
      narrative: r.s.reactions.map((x) => `${x.actorName}: ${x.title}.`).join(" ") + (r.s.surprises.length ? ` Surprise: ${r.s.surprises.map((s) => s.title).join(", ")}.` : ""),
      simShare: Math.round(share * 1000) / 1000,
      plausibility: plausibilityOf(share),
      estimatedLikelihood: share,
      trajectoryIds: r.s.trajectoryIds.slice(0, 50),
      effects: [...r.s.surprises.flatMap((s) => s.effects.map((e) => ({ ...e, source: `surprise:${s.id}` }))), ...macroDrift.map((e) => ({ ...e, source: "macro" }))],
      reactions: r.s.reactions,
      causalTimeline: causalTimelineOf(r.s, move, round),
      mechanismIds: mechIds,
      kpiPreview,
      rationale: r.s.reactions.flatMap((x) => x.evidence).slice(0, 6),
      newOpportunityHints: [],
      isCriticalRisk: r.kind === "critical_risk",
      surpriseIds: r.s.surpriseIds,
      representativeTrajectoryId: r.s.key,
      assumptions: k.cash < kp.cash && k.cash < 0 ? [{ id: `as-fin-${round}`, text: "Assumes additional financing is secured if cash goes negative", confidence: "assumption", provenance: "assumption", owner: "model" }] : [],
    } as FutureWorld;
  });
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

  let worlds = selectWorlds(samples, state, move, mechanisms, extra.previous, reactionTree.macroDrift);
  trace.push(systemStep("selection", round, 3, `Selected ${worlds.length} worlds: ${worlds.map((w) => w.kind).join(", ")}`, t0 + 1));

  const narrInput = worlds.map((w) => ({
    worldId: w.id,
    kind: w.kind,
    simShare: w.simShare,
    plausibility: w.plausibility,
    reactions: w.reactions.map((r) => ({ actorId: r.actorId, actorName: r.actorName, title: r.title, action: r.action })),
    surpriseTitles: reactionTree.surprises.filter((s) => w.surpriseIds?.includes(s.id)).map((s) => s.title),
    mechanismTitles: mechanisms.filter((m) => w.mechanismIds.includes(m.id)).map((m) => m.title),
    kpiDelta: Object.fromEntries(Object.entries(w.kpiPreview).map(([k, v]) => [k, (v as number) - (state.company.kpis[k as KpiKey] ?? 0)])) as Partial<Kpis>,
  }));
  const narr = await runAgent(registry.director.narratives, ctx({ worlds: narrInput }), deps.llm, agentRng(state, "narratives", 0, node.id));
  trace.push(narr.trace);
  warnings.push(...narr.warnings);
  worlds = worlds.map((w) => {
    const t = narr.output.worlds.find((x) => x.worldId === w.id);
    return t ? { ...w, title: t.title || w.title, narrative: t.narrative || w.narrative, newOpportunityHints: t.newOpportunityHints } : w;
  });

  const red = await runAgent(registry.redTeam, ctx({ worlds: narrInput.map((x, i) => ({ ...x, title: worlds[i].title })), mechanisms }), deps.llm, agentRng(state, "red_team", 0, node.id));
  trace.push(red.trace);
  warnings.push(...red.warnings);
  const cr = worlds.find((w) => w.isCriticalRisk);
  if (cr) {
    const i = worlds.indexOf(cr);
    worlds[i] = {
      ...cr,
      assumptions: [...(cr.assumptions ?? []), ...red.output.criticalRisk.preventiveActions.slice(0, 2).map((p, k) => ({ id: `as-prev-${round}-${k}`, text: `Preventive action: ${p}`, confidence: "assumption" as const, provenance: "inferred" as const, owner: "red_team" }))],
    };
  }

  worlds = calibrate(worlds, game);
  trace.push(systemStep("calibrator", round, 3, "Blended sim shares with pack base rates (uncalibrated)", t0 + 2));
  return { worlds, mechanisms, trajectoryStats: stats, reactionTree, agentTrace: trace, warnings: [...new Set(warnings)] };
}
