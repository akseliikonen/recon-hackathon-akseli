// Briefing & Research (PROMPT §6 #2; U1 World State 0): Phase 0 briefing, and the per-round
// research check (mock: from the country pack analogies).
import { BriefingSchema, ResearchOutputSchema } from "../../schemas";
import type { Briefing, Fact, Move, ResearchOutput } from "../../types";
import { buildAgentPrompt } from "../promptBuilder";
import { ROLE_CARDS } from "../roles";
import { fmtMoney, joinList, overlap, stripDot, tokens } from "../text";
import type { AgentContext, AgentDef } from "../types";

const card = ROLE_CARDS.briefing;
const WEAK = new Set(["placeholder", "assumption"]);

export type BriefingInput = Record<string, never> | undefined;

function briefingMock(ctx: AgentContext<BriefingInput>): Briefing {
  const { company, country, industry } = ctx.game;
  const name = company.identity.name;
  const cur = industry.currency;
  const comps = [...industry.competitors].sort((a, b) => b.marketSharePct.value - a.marketSharePct.value);
  const stakeholders = [...industry.partnerTypes, ...industry.otherActors, ...country.stakeholders];
  const uncertainties: string[] = [];
  const weak = (label: string, f: Pick<Fact<unknown>, "confidence">) => {
    if (WEAK.has(f.confidence) && uncertainties.length < 6) uncertainties.push(label);
  };
  weak(`Market size (${fmtMoney(industry.market.sizeAnnual.value, cur)} per year)`, industry.market.sizeAnnual);
  for (const c of comps.slice(0, 3)) weak(`How ${c.name} will react (${stripDot(c.reactionStyle.value)})`, c.reactionStyle);
  weak(`Store ramp-up curve`, industry.levers.rampCurve);
  weak(`Revenue per mature store`, industry.levers.matureRevenuePerStoreQ);
  for (const b of industry.baseRates.slice(0, 2)) weak(`Base rate: ${b.description}`, b.rate);
  if (!uncertainties.length) uncertainties.push("Incumbent reaction speed", "Store ramp-up");

  return {
    headline: `Entering ${country.name}: ${name} in ${industry.name}`,
    narrative:
      ctx.state.meta.strategicQuestion +
      ` ${name} starts from ${company.homeMarkets.map((m) => `${m.stores.value} stores in ${m.name}`).join(", ")}. ` +
      `The target market is worth about ${fmtMoney(industry.market.sizeAnnual.value, cur)} a year, growing ${industry.market.growthPctYoY.value}% and ${stripDot(industry.market.concentration.value).toLowerCase()}. ` +
      `${comps.length} competitor groups and ${stakeholders.length} other stakeholders shape the response.`,
    sections: [
      {
        id: "company",
        title: "Company situation",
        bullets: [
          stripDot(company.identity.description.value),
          `Revenue ${fmtMoney(company.financials.revenueAnnual.value, company.currency)} a year, cash ${fmtMoney(company.financials.cash.value, company.currency)}, debt capacity ${fmtMoney(company.financials.debtCapacity.value, company.currency)}`,
          ...company.strategicGoals.slice(0, 2).map((g) => `Goal: ${stripDot(g.value)}`),
        ],
      },
      {
        id: "market",
        title: "Market",
        bullets: [
          `Size ${fmtMoney(industry.market.sizeAnnual.value, cur)} a year, growth ${industry.market.growthPctYoY.value}% YoY, online ${industry.market.onlineSharePct.value}%`,
          stripDot(industry.market.concentration.value),
          stripDot(country.seasonality.value),
        ],
      },
      {
        id: "competitors",
        title: "Competitors",
        bullets: comps.slice(0, 5).map((c) => `${c.name}: ${c.marketSharePct.value}% share, ${c.stores.value} stores, price index ${c.priceIndex.value} (${stripDot(c.positioning.value)})`),
      },
      {
        id: "stakeholders",
        title: "Stakeholders and incentives",
        bullets: stakeholders.slice(0, 6).map((s) => `${s.name}: ${joinList(s.incentives.value.slice(0, 2).map((o) => o.text.toLowerCase()))}`),
      },
      {
        id: "regulation",
        title: "Regulation",
        bullets: [...country.regulation, ...industry.regulation].slice(0, 5).map((r) => `${r.title}: ${stripDot(r.description.value)}`),
      },
      {
        id: "evidence",
        title: "History and analogies",
        bullets: country.analogies.slice(0, 4).map((a) => `${a.entrant} (${a.sector}): ${a.outcome.value}. ${stripDot(a.incumbentReaction.value)}`),
      },
    ],
    keyUncertainties: uncertainties,
    companyFit: {
      strengths: company.capabilities.map((c) => stripDot(c.value)).slice(0, 5),
      constraints: company.constraints.map((c) => stripDot(c.value)).slice(0, 5),
    },
  };
}

export function createBriefingAgent(): AgentDef<BriefingInput, Briefing> {
  return {
    id: "briefing",
    role: "briefing",
    title: card.title,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "BRIEFING",
    outputSchema: BriefingSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: BriefingSchema,
        viewers: [{ type: "white", actorId: "briefing" }],
        retrieverId: "director",
        task:
          "Write the Phase 0 briefing of World State 0: headline, narrative, sections (company, market, competitors, stakeholders and incentives, regulation, history/analogies), " +
          "key uncertainties (facts with weak confidence) and company fit (strengths, constraints). Keep the provenance honest.",
      });
    },
    mock: (ctx) => briefingMock(ctx),
    describe: (o) => ({ summary: `Briefing: ${o.headline}`, effectsCount: 0 }),
  };
}

// ---------------------------------------------------------------------------
// Research check (each round)
// ---------------------------------------------------------------------------

export interface ResearchInput {
  move?: Move;
  /** Analogy / finding ids already posted (not repeated). */
  posted?: string[];
}

function researchMock(ctx: AgentContext<ResearchInput>): ResearchOutput {
  const { country } = ctx.game;
  const move = ctx.input?.move ?? ctx.move;
  const posted = new Set(ctx.input?.posted ?? []);
  const want = tokens(`${move?.title ?? ""} ${move?.actions.map((a) => `${a.lever} ${a.action}`).join(" ") ?? ""} ${ctx.state.company.strategy.entryMode}`);
  const scored = country.analogies
    .filter((a) => !posted.has(`analogy.${a.id}`))
    .map((a) => ({ a, s: overlap(tokens(`${a.entryMode.value} ${a.whatHappened.value} ${a.incumbentReaction.value} ${a.lessons.value.join(" ")}`), want) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || (x.a.id < y.a.id ? -1 : 1))
    .slice(0, 2);
  return {
    needed: scored.length > 0,
    queries: move ? [`${country.name}: market reaction to "${move.title}"`] : [],
    findings: scored.map(({ a }) => ({
      title: `Analogy: ${a.entrant} (${a.sector})`,
      description: `${stripDot(a.whatHappened.value)}. Incumbents: ${stripDot(a.incumbentReaction.value).toLowerCase()}. Lesson: ${stripDot(a.lessons.value[0] ?? "n/a").toLowerCase()}.`,
      evidence: [{ kind: "analogy" as const, ref: `analogy.${a.id}`, confidence: a.whatHappened.confidence }],
      ...(WEAK.has(a.whatHappened.confidence)
        ? { assumptions: [{ id: `as-analogy-${a.id}`, text: `The ${a.entrant} case is representative for this entry`, confidence: "assumption" as const, provenance: "inferred" as const, owner: "briefing", category: "evidence" }] }
        : {}),
    })),
  };
}

export function createResearchAgent(): AgentDef<ResearchInput, ResearchOutput> {
  return {
    id: "briefing.research",
    role: "briefing",
    title: `${card.title}: research check`,
    group: "white",
    tier: card.tier,
    scope: [],
    phase: "ACTORS_REACT",
    outputSchema: ResearchOutputSchema,
    buildPrompt(ctx) {
      return buildAgentPrompt({
        card,
        ctx,
        scope: [],
        schema: ResearchOutputSchema,
        viewers: [{ type: "white", actorId: "briefing" }],
        retrieverId: "research",
        task: "Is new information needed to judge this move? If yes, return queries and findings with evidence (data ids or analogies). Do not repeat findings already posted.",
        sections: [{ title: "ALREADY POSTED", body: (ctx.input?.posted ?? []).join(", ") || "(none)" }],
      });
    },
    mock: (ctx) => researchMock(ctx),
    describe: (o) => ({ summary: o.needed ? `Research: ${o.findings.map((f) => f.title).join("; ")}` : "Research: nothing new needed", effectsCount: 0 }),
  };
}
