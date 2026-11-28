// Red Team (PROMPT §6 #12; U4 Critical Risk world): critiques, blind spots, pre-mortem.
import { RedTeamSchema } from "../../schemas";
import type { Kpis, Mechanism, RedTeam } from "../../types";
import { buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { joinList, lowerFirst, stripDot } from "../text";
import type { AgentContext, AgentDef } from "../types";
import type { NarrativeWorldInput } from "./director";

const card = ROLE_CARDS.red_team;

export interface RedTeamInput {
  worlds: (NarrativeWorldInput & { title?: string })[];
  mechanisms?: Mechanism[];
}

const AT_RISK: (keyof Kpis)[] = ["cash", "ebitQ", "revenueQ", "grossMarginPct", "marketSharePct", "nps", "homeMarketStrain"];
const PREVENTIVE: Partial<Record<keyof Kpis, string>> = {
  cash: "Put further capex behind a stage gate tied to store payback (finance lever)",
  ebitQ: "Cap launch costs and marketing until the first stores pass break-even (marketing/finance levers)",
  revenueQ: "Test demand in one cluster before the rollout (timing lever)",
  grossMarginPct: "Lock supplier terms and private label before price moves (partnership/assortment levers)",
  marketSharePct: "Defend overlapping lines selectively instead of a broad price war (price lever)",
  nps: "Fund service level and staffing before opening more stores (operations/people levers)",
  homeMarketStrain: "Hire local country management to relieve the home organisation (people lever)",
};

/** Severity score of a world: larger = worse (code-computed KPI deltas only). */
export function harmScore(w: Pick<NarrativeWorldInput, "kpiDelta">): number {
  const d = w.kpiDelta ?? {};
  return -((d.ebitQ ?? 0) + (d.cash ?? 0) / 4 + (d.revenueQ ?? 0) / 10);
}

function redTeamMock(ctx: AgentContext<RedTeamInput>): RedTeam {
  const worlds = ctx.input.worlds;
  const tagged = worlds.find((w) => w.kind === "critical_risk");
  const worst = tagged ?? [...worlds].sort((a, b) => harmScore(b) - harmScore(a))[0];
  const critiques = worlds.flatMap((w) => {
    const out: RedTeam["critiques"] = [];
    const quiet = w.reactions.filter((r) => r.action !== "ignore").length === 0;
    if (quiet) out.push({ worldId: w.worldId, issue: "Every stakeholder stays passive; incumbents rarely ignore an entrant for long.", severity: 2 });
    const d = w.kpiDelta ?? {};
    if (w.simShare > 0.5 && (d.ebitQ ?? 0) >= 0 && (d.cash ?? 0) >= 0) out.push({ worldId: w.worldId, issue: "The most frequent world shows no cost of entry; check ramp-up and launch costs.", severity: 2 });
    return out;
  });
  const played = new Set(worlds.flatMap((w) => w.reactions.map((r) => r.actorId)));
  const blindSpots = Object.values(ctx.state.actors)
    .filter((a) => !played.has(a.id) && (a.type === "regulator" || a.type === "partner" || a.type === "internal"))
    .slice(0, 3)
    .map((a) => `No selected world tests a reaction by ${a.name}`);
  const optimismFlags = worlds
    .filter((w) => w.kpiDelta && Object.entries(w.kpiDelta).filter(([k]) => ["revenueQ", "ebitQ", "cash"].includes(k)).every(([, v]) => (v ?? 0) >= 0))
    .map((w) => `${w.title ?? w.worldId}: revenue, EBIT and cash all improve at once`);
  const kpisAtRisk = worst ? AT_RISK.filter((k) => (k === "homeMarketStrain" ? (worst.kpiDelta?.[k] ?? 0) > 0 : (worst.kpiDelta?.[k] ?? 0) < 0)) : [];
  const chain = worst ? [...worst.reactions.filter((r) => r.action !== "ignore").map((r) => r.title), ...(worst.surpriseTitles ?? [])].slice(0, 5) : [];
  const mech = ctx.input.mechanisms?.find((m) => m.kind === "risk") ?? ctx.input.mechanisms?.[0];
  const fullChain = chain.length >= 2 ? chain : [...chain, ...(mech?.chain ?? ["Slower ramp-up than planned", "Losses accumulate"])].slice(0, 5);
  const triggers = [
    ...(mech?.thresholds ?? []).map((t) => t.description),
    ...(worst?.reactions ?? []).filter((r) => r.action !== "ignore").slice(0, 2).map((r) => `${r.actorName} starts to ${lowerFirst(r.title.split(": ").pop() ?? r.action)}`),
  ].slice(0, 4);
  const company = ctx.game.company.identity.name;
  return {
    critiques,
    blindSpots,
    optimismFlags,
    criticalRisk: {
      ...(worst ? { candidateWorldId: worst.worldId } : {}),
      title: worst ? `Pre-mortem: ${stripDot(fullChain[0] ?? "pressure builds")}` : "Pre-mortem: the entry stalls",
      narrative: `${company}'s entry fails if ${joinList(fullChain.map((c) => lowerFirst(stripDot(c))), "then")}. ${kpisAtRisk.length ? `${joinList(kpisAtRisk.map(String))} take the hit.` : ""}`.trim(),
      chain: fullChain.length >= 1 ? fullChain : ["Ramp-up slower than planned"],
      triggers: triggers.length ? triggers : ["Store revenue below plan two quarters in a row"],
      kpisAtRisk: kpisAtRisk.map(String),
      preventiveActions: (kpisAtRisk.length ? kpisAtRisk : (["cash", "revenueQ"] as (keyof Kpis)[])).map((k) => PREVENTIVE[k]).filter((x): x is string => !!x).slice(0, 3),
    },
  };
}

export function createRedTeamAgent(): AgentDef<RedTeamInput, RedTeam> {
  return {
    id: "red_team",
    role: "red_team",
    title: card.title,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "UPDATE_WORLD",
    outputSchema: RedTeamSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: RedTeamSchema,
        viewers: [{ type: "white", actorId: "red_team" }],
        retrieverId: "red_team",
        task:
          "Challenge the selected worlds: critiques per world (severity 1–3), blind spots, optimism flags. Then define the Critical Risk world (pre-mortem): " +
          "pick an existing world id as candidate if one qualifies, give the chain, triggers to watch, KPIs at risk and preventive actions. No invented KPI values.",
        sections: [
          { title: "SELECTED WORLDS", body: JSON.stringify(ctx.input.worlds) },
          { title: "MECHANISMS", body: JSON.stringify((ctx.input.mechanisms ?? []).map((m) => ({ id: m.id, title: m.title, chain: m.chain, frequency: m.frequency }))) },
        ],
      });
    },
    mock: (ctx) => redTeamMock(ctx),
    finalize(output, ctx) {
      const warnings: string[] = [];
      const ids = new Set(ctx.input.worlds.map((w) => w.worldId));
      const critiques = output.critiques.filter((c) => ids.has(c.worldId));
      if (critiques.length < output.critiques.length) warnings.push("red_team: critiques of unknown worlds dropped");
      const cr = { ...output.criticalRisk };
      if (cr.candidateWorldId !== undefined && !ids.has(cr.candidateWorldId)) {
        warnings.push(`red_team: candidate world "${cr.candidateWorldId}" is not among the selected worlds`);
        delete cr.candidateWorldId;
      }
      return { output: { ...output, critiques, criticalRisk: cr }, warnings };
    },
    describe: (o) => ({ summary: `Red Team: ${o.criticalRisk.title}; ${o.critiques.length} critique(s), ${o.blindSpots.length} blind spot(s)`, effectsCount: 0 }),
  };
}
