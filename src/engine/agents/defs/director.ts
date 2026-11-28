// Director (Game Master), PROMPT §6 #1 as amended by U4: wave activation, mechanism titling
// (pattern discovery over code-computed candidates) and scenario narratives. Numbers come from code.
import { DEFAULTS } from "../../config";
import { DirectorActivationSchema, PatternDiscoverySchema, ScenarioNarrativesSchema } from "../../schemas";
import type { Rng } from "../../rng";
import { hasOwnKey } from "../../world/paths";
import type {
  ActorType,
  DirectorActivation,
  FutureWorld,
  GameContext,
  Kpis,
  LeverId,
  Mechanism,
  PatternDiscovery,
  Plausibility,
  ReactionTreeEntry,
  ScenarioNarratives,
  WorldState,
} from "../../types";
import { actorDefOf, buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { joinList, lowerFirst, pick, stripDot } from "../text";
import type { AgentContext, AgentDef } from "../types";
import { firedTriggers } from "./actors";

const card = ROLE_CARDS.director;
const WHITE = [{ type: "white" as const, actorId: "director" }];

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

export interface DirectorActivationInput {
  /** Actors that may be activated (default: every actor in the state). */
  candidates?: string[];
  /** Earlier waves of this decision. */
  upstream?: ReactionTreeEntry[];
  /** Actors already played in earlier waves (not re-activated). */
  alreadyActivated?: string[];
  /** Cap (default DEFAULTS.maxActorsPerWave = 5). */
  maxActors?: number;
}

/** How strongly a lever touches each actor type (generic engine knowledge, not pack data). */
const LEVER_AFFINITY: Record<LeverId, Partial<Record<ActorType, number>>> = {
  capacity: { competitor: 1.5, partner: 1.5, regulator: 1, customer: 1, internal: 1, public: 0.5 },
  location: { competitor: 1.5, partner: 1.5, regulator: 1, customer: 1, public: 0.5 },
  channel: { competitor: 1, partner: 1.5, customer: 1 },
  price: { competitor: 2, customer: 2, internal: 0.5 },
  assortment: { customer: 1, partner: 1, competitor: 1 },
  marketing: { customer: 1.5, competitor: 1, public: 0.5 },
  partnership: { partner: 2, regulator: 1, competitor: 0.5 },
  finance: { internal: 2 },
  people: { internal: 1.5, public: 1 },
  operations: { internal: 1.5, partner: 1 },
  timing: { internal: 0.5 },
  exit: { public: 1.5, customer: 1, partner: 1, competitor: 1, internal: 1 },
  none: {},
};

function typeOf(game: GameContext, state: WorldState, id: string): ActorType | undefined {
  return hasOwnKey(state.actors, id) ? state.actors[id].type : actorDefOf(game, id)?.type;
}

interface Scored {
  actorId: string;
  score: number;
  reasons: string[];
}

/** Deterministic activation scores (used by the mock and to sanity-check live output). */
export function scoreActivations(ctx: AgentContext<DirectorActivationInput>): Scored[] {
  const { game, state, move } = ctx;
  const input = ctx.input ?? {};
  const wave = ctx.wave ?? 0;
  const done = new Set(input.alreadyActivated ?? []);
  const candidates = (input.candidates ?? Object.keys(state.actors)).filter((id) => !done.has(id) && typeOf(game, state, id));
  const upstream = (input.upstream ?? []).flatMap((e) => e.options.map((o) => ({ ...o, wave: e.wave })));
  const out: Scored[] = [];
  for (const id of candidates) {
    const type = typeOf(game, state, id)!;
    const reasons: string[] = [];
    let score = 0;
    const fired = firedTriggers(game, state, id);
    if (fired.length) {
      const best = fired.reduce((a, b) => (a.priority <= b.priority ? a : b));
      score += 4 - best.priority;
      reasons.push(stripDot(best.reason));
    }
    if (wave === 0 && move) {
      const levers = [...new Set(move.actions.map((a) => a.lever))];
      let lv = 0;
      const touched: string[] = [];
      for (const l of levers) {
        const w = LEVER_AFFINITY[l]?.[type] ?? 0;
        if (w > 0) touched.push(l);
        lv += w;
      }
      if (lv > 0) {
        score += Math.min(3, lv);
        reasons.push(`move touches ${joinList(touched)}`);
      }
    }
    if (wave > 0) {
      let up = 0;
      let because: string | undefined;
      for (const o of upstream) {
        if (o.actorId === id || o.effects.length === 0) continue;
        let w = 0;
        for (const e of o.effects) {
          const p = e.path;
          if (p.startsWith("actors.") || p === "market.priceLevelIndex") w += type === "competitor" ? 1.5 : type === "customer" ? 0.8 : 0;
          else if (p.startsWith("company.kpis.") || p === "company.operating.demandMult") w += type === "internal" ? 1 : type === "customer" ? 0.5 : 0;
          else if (p.startsWith("company.")) w += type === "internal" ? 1.5 : type === "partner" ? 0.3 : 0;
          else if (p.startsWith("environment.")) w += type === "public" || type === "regulator" ? 1 : type === "internal" ? 0.5 : 0;
        }
        w *= o.likelihood;
        if (w > up) because = o.title;
        up = Math.max(up, w) + Math.min(up, w) * 0.25;
      }
      if (up > 0) {
        score += Math.min(3, up * 1.5);
        if (because) reasons.push(`reacts to ${lowerFirst(because)}`);
      }
    }
    if (type === "competitor" && hasOwnKey(state.actors, id)) {
      const k = state.actors[id].kpis;
      const pressure = (k.aggressiveness ?? 0.5) + (k.overlap ?? 0.5);
      score *= 0.6 + 0.4 * pressure;
    }
    if (score >= 1) out.push({ actorId: id, score: Math.round(score * 100) / 100, reasons });
  }
  out.sort((a, b) => b.score - a.score || (a.actorId < b.actorId ? -1 : 1));
  return out;
}

function activationMock(ctx: AgentContext<DirectorActivationInput>): DirectorActivation {
  const wave = ctx.wave ?? 0;
  const max = Math.min(ctx.input?.maxActors ?? DEFAULTS.maxActorsPerWave, DEFAULTS.maxActorsPerWave);
  const scored = scoreActivations(ctx);
  const picked = scored.slice(0, max);
  const notes = scored.length > max ? [`${scored.length - max} further actor(s) had a reason to react but the wave cap is ${max}`] : [];
  return {
    wave,
    activations: picked.map((s) => ({ actorId: s.actorId, reason: s.reasons.join("; ") || "affected by the round", priority: (s.score >= 3 ? 1 : s.score >= 2 ? 2 : 3) as 1 | 2 | 3 })),
    stop: picked.length === 0 || wave >= DEFAULTS.maxWaves - 1,
    rejections: [],
    consistencyNotes: notes,
  };
}

export function createDirectorActivationAgent(): AgentDef<DirectorActivationInput, DirectorActivation> {
  return {
    id: "director",
    role: "director",
    title: card.title,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "ACTORS_REACT",
    outputSchema: DirectorActivationSchema,
    buildPrompt(ctx) {
      const max = Math.min(ctx.input?.maxActors ?? DEFAULTS.maxActorsPerWave, DEFAULTS.maxActorsPerWave);
      const candidates = (ctx.input?.candidates ?? Object.keys(ctx.state.actors)).filter((id) => !(ctx.input?.alreadyActivated ?? []).includes(id));
      const lines = candidates.map((id) => {
        const def = actorDefOf(ctx.game, id);
        return `- ${id} (${typeOf(ctx.game, ctx.state, id)}): ${def?.description ?? ""} Triggers: ${(def?.triggers ?? []).map((t) => `${t.reason} [p${t.priority}]`).join("; ") || "none"}`;
      });
      const up = (ctx.input?.upstream ?? []).flatMap((e) => e.options.map((o) => `- w${e.wave} ${o.id} [${o.actorId}] ${o.title} ~${o.likelihood}`));
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: DirectorActivationSchema,
        viewers: WHITE,
        retrieverId: "director",
        task: `Wave ${ctx.wave ?? 0}: choose at most ${max} actors to activate from the candidates, each with a reason and priority 1–3. Set stop=true if no further wave is needed after this one (no material reactions expected, or wave ${DEFAULTS.maxWaves - 1} is the last). Use only candidate ids.`,
        sections: [
          { title: "CANDIDATE ACTORS", body: lines.join("\n") || "(none)" },
          { title: "EARLIER WAVES", body: up.join("\n") || "(none)" },
        ],
      });
    },
    mock: (ctx) => activationMock(ctx),
    finalize(output, ctx) {
      const warnings: string[] = [];
      const wave = ctx.wave ?? 0;
      const max = Math.min(ctx.input?.maxActors ?? DEFAULTS.maxActorsPerWave, DEFAULTS.maxActorsPerWave);
      const done = new Set(ctx.input?.alreadyActivated ?? []);
      const allowed = new Set((ctx.input?.candidates ?? Object.keys(ctx.state.actors)).filter((id) => !done.has(id) && typeOf(ctx.game, ctx.state, id)));
      const seen = new Set<string>();
      const activations = output.activations.filter((a) => {
        if (!allowed.has(a.actorId)) {
          warnings.push(`director: activation of unknown or already-played actor "${a.actorId}" dropped`);
          return false;
        }
        if (seen.has(a.actorId)) return false;
        seen.add(a.actorId);
        return true;
      });
      if (activations.length > max) warnings.push(`director: ${activations.length} activations capped at ${max}`);
      const capped = activations.slice(0, max);
      const upIds = new Set((ctx.input?.upstream ?? []).flatMap((e) => e.options.map((o) => o.id)));
      return {
        output: {
          ...output,
          wave,
          activations: capped,
          stop: output.stop || capped.length === 0 || wave >= DEFAULTS.maxWaves - 1,
          rejections: output.rejections.filter((r) => upIds.has(r.optionId)),
        },
        warnings,
      };
    },
    describe: (o) => ({
      summary: o.activations.length ? `Wave ${o.wave}: activates ${o.activations.map((a) => `${a.actorId} (p${a.priority})`).join(", ")}${o.stop ? "; last wave" : ""}` : `Wave ${o.wave}: no actor activated; stop`,
      effectsCount: 0,
      actorIds: o.activations.map((a) => a.actorId),
    }),
  };
}

// ---------------------------------------------------------------------------
// Pattern discovery: titling code-computed mechanism candidates (U4 step 3, 1 call)
// ---------------------------------------------------------------------------

export interface PatternInput {
  /** Candidate mechanisms from the deterministic trajectory statistics (frequencies are code's). */
  candidates: Mechanism[];
  /** Code-computed divergence hints (e.g. "price war present"). */
  divergenceHints?: string[];
  trajectories?: number;
}

function titleFromChain(chain: string[], rng: Rng): string {
  const first = stripDot(chain[0]);
  const last = stripDot(chain[chain.length - 1]);
  return pick(rng, [`${upper(first)} leads to ${lowerFirst(last)}`, `${upper(first)} → ${lowerFirst(last)}`, `From ${lowerFirst(first)} to ${lowerFirst(last)}`]);
}
const upper = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function createPatternAgent(): AgentDef<PatternInput, PatternDiscovery> {
  return {
    id: "director.patterns",
    role: "director",
    title: `${card.title}: pattern discovery`,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "UPDATE_WORLD",
    outputSchema: PatternDiscoverySchema,
    buildPrompt(ctx) {
      const cands = ctx.input.candidates.map((m) => ({ id: m.id, chain: m.chain, frequency: m.frequency, affectedKpis: m.affectedKpis, thresholds: m.thresholds, kind: m.kind }));
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: PatternDiscoverySchema,
        viewers: WHITE,
        retrieverId: "director",
        task:
          `Across ${ctx.input.trajectories ?? "the"} simulated trajectories, these causal chains recur. For each candidate (keep its id) give a short insight title, ` +
          `a one-sentence description and a clearer chain wording. Do NOT change frequencies, thresholds or KPIs: they come from the simulation. ` +
          `Then list the factors that explain why trajectories diverge.`,
        sections: [
          { title: "MECHANISM CANDIDATES", body: JSON.stringify(cands) },
          { title: "DIVERGENCE HINTS", body: (ctx.input.divergenceHints ?? []).join("\n") || "(none)" },
        ],
      });
    },
    mock(ctx, rng) {
      return {
        mechanisms: ctx.input.candidates.map((m) => ({
          ...m,
          title: m.title && !m.title.startsWith("mech") ? m.title : titleFromChain(m.chain, rng),
          description: m.description ?? `${upper(joinList(m.chain.map((c) => lowerFirst(stripDot(c))), "then"))}; seen in ${Math.round(m.frequency * 100)}% of simulated trajectories.`,
        })),
        divergenceFactors: ctx.input.divergenceHints?.length ? [...ctx.input.divergenceHints] : ctx.input.candidates.slice(0, 3).map((m) => `Whether ${lowerFirst(stripDot(m.chain[0]))} happens`),
      };
    },
    finalize(output, ctx, info) {
      // Numbers win: frequency, thresholds, KPIs, trajectory ids and evidence stay the code's.
      const warnings: string[] = [];
      const byId = new Map(output.mechanisms.map((m) => [m.id, m]));
      for (const m of output.mechanisms) if (!ctx.input.candidates.some((c) => c.id === m.id)) warnings.push(`director.patterns: unknown mechanism "${m.id}" dropped`);
      let fb: PatternDiscovery | undefined;
      const mechanisms = ctx.input.candidates.map((c) => {
        const llm = byId.get(c.id);
        if (!llm) {
          fb ??= info.fallback();
          return fb.mechanisms.find((x) => x.id === c.id) ?? c;
        }
        return { ...c, title: llm.title, description: llm.description ?? c.description, chain: llm.chain.length >= 2 ? llm.chain : c.chain, ...(llm.kind ? { kind: c.kind ?? llm.kind } : {}) };
      });
      return { output: { mechanisms, divergenceFactors: output.divergenceFactors }, warnings };
    },
    describe: (o) => ({ summary: `Mechanisms: ${o.mechanisms.map((m) => m.title).join("; ") || "none"}`, effectsCount: 0 }),
  };
}

// ---------------------------------------------------------------------------
// Scenario narratives (U4 step 4, 1 call)
// ---------------------------------------------------------------------------

export interface NarrativeWorldInput {
  worldId: string;
  kind: FutureWorld["kind"];
  simShare: number;
  plausibility: Plausibility;
  /** Realised reactions (title = "<actor>: <action label>"). */
  reactions: { actorId: string; actorName: string; title: string; action: string }[];
  surpriseTitles?: string[];
  mechanismTitles?: string[];
  /** Code-computed KPI change vs the parent state. */
  kpiDelta?: Partial<Kpis>;
  opportunityHints?: string[];
}

export interface NarrativeInput {
  worlds: NarrativeWorldInput[];
}

const KIND_TITLES: Record<FutureWorld["kind"], string[]> = {
  baseline: ["Measured response", "Steady grind", "Business as usual"],
  critical_risk: ["Squeeze", "Two-front pressure", "Margin trap"],
  discovery: ["Unexpected opening", "Side door", "Hidden lever"],
  other: ["Alternative path", "Different turn", "Mixed signals"],
};

const KPI_WORDS: Partial<Record<keyof Kpis, string>> = { revenueQ: "revenue", ebitQ: "EBIT", cash: "cash", marketSharePct: "market share", grossMarginPct: "gross margin", awareness: "awareness", nps: "customer sentiment" };

export function kpiDirectionText(delta: Partial<Kpis> | undefined): string {
  if (!delta) return "";
  const ups: string[] = [];
  const downs: string[] = [];
  for (const [k, w] of Object.entries(KPI_WORDS)) {
    const v = delta[k as keyof Kpis];
    if (v === undefined || Math.abs(v) < 1e-9) continue;
    (v > 0 ? ups : downs).push(w!);
  }
  const parts = [];
  if (ups.length) parts.push(`${joinList(ups)} ${ups.length > 1 ? "rise" : "rises"}`);
  if (downs.length) parts.push(`${joinList(downs)} ${downs.length > 1 ? "fall" : "falls"}`);
  return parts.length ? `${upper(parts.join(", while "))}.` : "The key figures barely move.";
}

/** "Alpha Mart: Match prices" → "Alpha Mart: match prices". */
function reactionPhrase(x: { actorName: string; title: string }): string {
  const label = x.title.includes(": ") ? x.title.split(": ").slice(1).join(": ") : x.title;
  return `${x.actorName}: ${lowerFirst(label)}`;
}

function narrativeMock(ctx: AgentContext<NarrativeInput>, rng: Rng): ScenarioNarratives {
  const company = ctx.game.company.identity.name;
  return {
    worlds: ctx.input.worlds.map((w) => {
      const r = w.reactions.filter((x) => x.action !== "ignore");
      const lead = r[0];
      const title = `${pick(rng, KIND_TITLES[w.kind])}: ${lead ? lead.title : `the market lets ${company} in`}`;
      const story = [
        r.length ? `${r.slice(0, 3).map((x) => reactionPhrase(x)).join("; ")}.` : `Most stakeholders hold course while ${company} settles in.`,
        w.surpriseTitles?.length ? `On top of that: ${lowerFirst(joinList(w.surpriseTitles))}.` : "",
        kpiDirectionText(w.kpiDelta),
        w.mechanismTitles?.length ? `The recurring pattern behind it: ${lowerFirst(w.mechanismTitles[0])}.` : "",
        `Seen in about ${Math.round(w.simShare * 100)}% of simulated trajectories (${w.plausibility} plausibility, uncalibrated).`,
      ].filter(Boolean);
      const hints = [...(w.opportunityHints ?? [])];
      if ((w.kpiDelta?.cash ?? 0) < 0) hints.push("Stage the next commitments behind a cash stage gate");
      if (r.some((x) => /price|undercut/i.test(`${x.action} ${x.title}`))) hints.push("Answer price pressure where switching is low rather than across the range");
      return { worldId: w.worldId, title, narrative: story.join(" "), newOpportunityHints: [...new Set(hints)].slice(0, 3) };
    }),
  };
}

export function createNarrativeAgent(): AgentDef<NarrativeInput, ScenarioNarratives> {
  return {
    id: "director.narratives",
    role: "director",
    title: `${card.title}: scenario narratives`,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "UPDATE_WORLD",
    outputSchema: ScenarioNarrativesSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: ScenarioNarrativesSchema,
        viewers: WHITE,
        retrieverId: "director",
        task:
          "Write a title and a short narrative (3–5 sentences) for each selected future world, plus up to 3 new opportunity hints. " +
          "Describe directions and mechanisms; do not write KPI numbers (they are shown from the state model). Keep each worldId.",
        sections: [{ title: "SELECTED WORLDS", body: JSON.stringify(ctx.input.worlds) }],
      });
    },
    mock: narrativeMock,
    finalize(output, ctx, info) {
      const warnings: string[] = [];
      const ids = ctx.input.worlds.map((w) => w.worldId);
      const byId = new Map(output.worlds.filter((w) => ids.includes(w.worldId)).map((w) => [w.worldId, w]));
      if (byId.size < output.worlds.length) warnings.push("director.narratives: narratives for unknown worlds dropped");
      let fb: ScenarioNarratives | undefined;
      const worlds = ids.map((id) => {
        const w = byId.get(id);
        if (w) return w;
        fb ??= info.fallback();
        if (info.source === "live") warnings.push(`director.narratives: no narrative for ${id}; used the mock`);
        return fb.worlds.find((x) => x.worldId === id)!;
      });
      return { output: { worlds }, warnings };
    },
    describe: (o) => ({ summary: `Narratives: ${o.worlds.map((w) => w.title).join(" | ")}`, effectsCount: 0 }),
  };
}
