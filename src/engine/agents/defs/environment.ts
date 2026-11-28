// Environment & Surprise (PROMPT §6 #11): macro drift + emergent surprises. Pack-list
// surprises are rolled by code on the "surprise" stream; this agent only proposes extras.
import { EnvironmentOutputSchema } from "../../schemas";
import type { Rng } from "../../rng";
import { seasonFor } from "../../world/calendar";
import { hasOwnKey } from "../../world/paths";
import type { EmergentSurprise, EnvironmentOutput, ReactionTreeEntry, SurpriseCandidate } from "../../types";
import { buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { rejectionWarnings, sanitizeEffects } from "../sanitize";
import { AGENT_SCOPES, MACRO_DRIFT_SCOPE } from "../scopes";
import type { AgentContext, AgentDef } from "../types";

const card = ROLE_CARDS.environment;
/** Emergent surprises are rare by construction; higher LLM estimates are capped (honesty rule). */
export const MAX_EMERGENT_LIKELIHOOD = 0.35;

export interface EnvironmentInput {
  upstream?: ReactionTreeEntry[];
}

const r2 = (v: number, step: number) => Math.round(v / step) * step;

function environmentMock(ctx: AgentContext<EnvironmentInput>, rng: Rng): EnvironmentOutput {
  const { state, game } = ctx;
  const round = state.meta.round;
  const drift = [
    { path: "environment.macro.consumerConfidence", value: Math.round(r2(rng.normal(0, 1.2), 0.5) * 10) / 10, reason: "Quarterly drift in consumer confidence" },
    { path: "environment.macro.interestRatePct", value: Math.round(r2(rng.normal(0, 0.12), 0.05) * 100) / 100, reason: "Rate expectations move" },
    { path: "environment.macro.inflationPct", value: Math.round(r2(rng.normal(0, 0.15), 0.05) * 100) / 100, reason: "Inflation drift" },
  ]
    .filter((d) => d.value !== 0)
    .map((d) => ({ ...d, op: "add" as const, source: "environment" }));

  const surprises: EmergentSurprise[] = [];
  const options = (ctx.input?.upstream ?? []).flatMap((e) => e.options);
  const priceCutters = new Set(options.filter((o) => o.effects.some((e) => e.path === "market.priceLevelIndex" && e.op === "mul" && typeof e.value === "number" && e.value < 1)).map((o) => o.actorId));
  const listChance = (cat: string) => {
    const xs = game.industry.surprises.filter((s) => s.category === cat).map((s) => s.chancePerRound.value);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0.05;
  };
  if (priceCutters.size >= 2) {
    surprises.push({
      id: `emg-r${round}-price-war`,
      title: "Price moves spiral into a price war",
      description: `${priceCutters.size} players cut prices in the same quarter; the rest of the market follows.`,
      category: "competitor",
      likelihood: Math.round(Math.min(0.3, 0.1 + 0.05 * priceCutters.size) * 100) / 100,
      effects: [
        { path: "market.priceLevelIndex", op: "mul", value: 0.97, durationRounds: 2, reason: "Market-wide price war", source: "environment" },
        { path: "company.operating.demandMult", op: "mul", value: 0.98, durationRounds: 2, reason: "Customers wait for the next cut", source: "environment" },
      ],
      rationale: "Several simultaneous price cuts in a concentrated market tend to escalate.",
      evidence: [{ kind: "assumption", ref: "assumption", confidence: "assumption", note: "Emergent: combination of upstream reaction options" }],
    });
  }
  const competitors = game.industry.competitors.filter((c) => c.triggers.length > 0 && hasOwnKey(state.actors, c.id));
  const weakest = [...competitors].sort((a, b) => a.marketSharePct.value - b.marketSharePct.value)[0];
  if (weakest) {
    surprises.push({
      id: `emg-r${round}-retreat-${weakest.id}`,
      title: `${weakest.name} scales back expansion`,
      description: `Under margin pressure, ${weakest.name} pauses openings and turns defensive.`,
      category: "competitor",
      likelihood: Math.round(Math.min(0.15, Math.max(0.03, listChance("competitor") / 2)) * 100) / 100,
      effects: [
        { path: `actors.${weakest.id}.posture`, op: "set", value: "passive", reason: "Retreat", source: "environment" },
        { path: `actors.${weakest.id}.kpis.aggressiveness`, op: "add", value: -0.1, reason: "Less pressure from a weakened rival", source: "environment" },
      ],
      rationale: "The smallest player with an expansion plan is most exposed when a new entrant adds pressure.",
      evidence: [{ kind: "data", ref: `actor.${weakest.id}`, confidence: weakest.marketSharePct.confidence }],
    });
  }
  const season = seasonFor(game.industry, state.meta, round);
  if (season?.isPeak && surprises.length < 3) {
    surprises.push({
      id: `emg-r${round}-peak-${season.seasonId}`,
      title: `${season.label}: demand arrives early`,
      description: `${season.label} demand comes forward; stores with stock win the first weeks.`,
      category: "demand",
      likelihood: Math.round(Math.min(0.25, 0.1 + rng.next() * 0.1) * 100) / 100,
      effects: [{ path: "company.operating.demandMult", op: "mul", value: 1.04, durationRounds: 1, reason: "Early peak demand", source: "environment" }],
      rationale: "Peak-season timing varies from year to year.",
      evidence: [{ kind: "data", ref: "market.seasons", confidence: season.seasonFactor.confidence }],
    });
  }
  return { macroDrift: drift, emergentSurprises: surprises.slice(0, 3), notes: `${state.meta.quarterLabel}: ${drift.length} macro drift effect(s), ${surprises.length} emergent surprise candidate(s).` };
}

export function createEnvironmentAgent(): AgentDef<EnvironmentInput, EnvironmentOutput> {
  const scope = AGENT_SCOPES.environment;
  return {
    id: "environment",
    role: "environment",
    title: card.title,
    group: "white",
    tier: card.tier,
    scope,
    phase: "UPDATE_WORLD",
    outputSchema: EnvironmentOutputSchema,
    buildPrompt(ctx) {
      const list = ctx.game.industry.surprises.map((s) => `${s.id} (${s.category})`).join(", ");
      const ups = (ctx.input?.upstream ?? []).flatMap((e) => e.options.map((o) => `${o.id} [${o.actorId}] ${o.title} ~${o.likelihood}`));
      return buildAgentPrompt({
        card,
        ctx,
        scope,
        schema: EnvironmentOutputSchema,
        viewers: [{ type: "white", actorId: "environment" }],
        retrieverId: "environment",
        task:
          `Propose this quarter's macro drift (small add/mul effects on environment.macro.* only) and at most 3 emergent surprises not on the pack list (${list || "empty"}), ` +
          `each with a modest likelihood (≤ ${MAX_EMERGENT_LIKELIHOOD}), effects within scope, rationale and evidence.`,
        sections: [{ title: "REACTION OPTIONS THIS DECISION", body: ups.join("\n") || "(none)" }],
      });
    },
    mock: environmentMock,
    finalize(output, ctx) {
      const warnings: string[] = [];
      const companyId = ctx.state.meta.companyId;
      const drift = sanitizeEffects(output.macroDrift, { scope: MACRO_DRIFT_SCOPE, companyId, companySide: false, agentId: "environment" });
      warnings.push(...rejectionWarnings("environment", drift.rejected, "macroDrift"));
      const listIds = new Set(ctx.game.industry.surprises.map((s) => s.id));
      const round = ctx.state.meta.round;
      const emergentSurprises = output.emergentSurprises
        .filter((s) => {
          if (listIds.has(s.id)) warnings.push(`environment: "${s.id}" is a pack-list surprise (rolled by code); dropped`);
          return !listIds.has(s.id);
        })
        .map((s, k) => {
          const fx = sanitizeEffects(s.effects, { scope, companyId, companySide: false, agentId: "environment" });
          warnings.push(...rejectionWarnings("environment", fx.rejected, s.id));
          let likelihood = s.likelihood;
          if (likelihood > MAX_EMERGENT_LIKELIHOOD) {
            warnings.push(`environment: likelihood of "${s.title}" capped at ${MAX_EMERGENT_LIKELIHOOD}`);
            likelihood = MAX_EMERGENT_LIKELIHOOD;
          }
          const id = s.id.startsWith(`emg-r${round}-`) ? s.id : `emg-r${round}-${k + 1}`;
          return { ...s, id, likelihood, effects: fx.kept };
        });
      return { output: { ...output, macroDrift: drift.kept, emergentSurprises }, warnings };
    },
    describe: (o) => ({
      summary: `Environment: ${o.macroDrift.length} macro drift effect(s); emergent: ${o.emergentSurprises.map((s) => `${s.title} ~${Math.round(s.likelihood * 100)}%`).join(", ") || "none"}`,
      effectsCount: o.macroDrift.length + o.emergentSurprises.reduce((s, x) => s + x.effects.length, 0),
    }),
  };
}

/** Emergent surprises → sampler candidates (source "emergent"). */
export function emergentToCandidates(output: EnvironmentOutput): SurpriseCandidate[] {
  return output.emergentSurprises.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description,
    category: s.category,
    likelihood: s.likelihood,
    effects: s.effects,
    source: "emergent",
    rationale: s.rationale,
    evidence: s.evidence,
  }));
}
