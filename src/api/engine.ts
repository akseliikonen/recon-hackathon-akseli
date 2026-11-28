// The engine as the router sees it: one method per endpoint. The router takes an EngineFacade by
// injection (tests pass a fake); `createEngineFacade(env)` is the real one.
//
// Endpoints whose engine function does not exist yet throw NotImplementedError (HTTP 501).
// The controller wires them at merge (see the TODO(wire) markers).
import bundle from "../../data/bundle";
import { DataError, createFileProviders, parseCompanyProfile, resolveContext, type ProviderSet } from "../engine/data";
import { createRoot, buildInitialState } from "../engine/world";
import type { Briefing, GameContext, GameContextRef } from "../engine/types";
import { ApiHttpError } from "./errors";
import { buildCatalog } from "./catalog";
import { createLlmClient } from "../engine/llm/client";
import { buildReport } from "../engine/report";
import { analyzeForProfile, chooseWorld, emptyBelief, entryOptions, moreFutures, newGame, parseMove, runRound, suggestMoves } from "../engine/orchestrator";
import { applyFeedback, type LeadershipBeliefState, type LearningResult } from "../engine/learning";
import { orgKnowledgeFor } from "../../data/org";
import type { Env } from "./env";
import { previewEntry } from "./preview";
import type {
  Catalog,
  ChooseWorldRequest,
  ChooseWorldResult,
  EntryOptions,
  EntryOptionsRequest,
  EntryPreview,
  EntryPreviewRequest,
  MoreFuturesRequest,
  NewGameRequest,
  NewGameResult,
  ParseMoveRequest,
  ParseMoveResult,
  Report,
  ReportRequest,
  RoundResult,
  LearningAnalyzeRequest,
  LearningFeedbackRequest,
  LearningProfilesRequest,
  LearningProfilesResult,
  RunRoundRequest,
  SuggestMovesRequest,
  SuggestMovesResult,
} from "./types";

type MaybePromise<T> = T | Promise<T>;

export interface EngineFacade {
  catalog(): MaybePromise<Catalog>;
  newGame(req: NewGameRequest): MaybePromise<NewGameResult>;
  entryOptions(req: EntryOptionsRequest): MaybePromise<EntryOptions>;
  entryPreview(req: EntryPreviewRequest): MaybePromise<EntryPreview>;
  parseMove(req: ParseMoveRequest): MaybePromise<ParseMoveResult>;
  suggestMoves(req: SuggestMovesRequest): MaybePromise<SuggestMovesResult>;
  runRound(req: RunRoundRequest): MaybePromise<RoundResult>;
  moreFutures(req: MoreFuturesRequest): MaybePromise<RoundResult>;
  chooseWorld(req: ChooseWorldRequest): MaybePromise<ChooseWorldResult>;
  report(req: ReportRequest): MaybePromise<Report>;
  learningProfiles(req: LearningProfilesRequest): MaybePromise<LearningProfilesResult>;
  learningAnalyze(req: LearningAnalyzeRequest): MaybePromise<LearningResult>;
  learningFeedback(req: LearningFeedbackRequest): MaybePromise<{ belief: LeadershipBeliefState }>;
}

/** Seed when the client sends none (deterministic: the same inputs give the same World State 0). */
export const DEFAULT_SEED = 1;

let cachedProviders: ProviderSet | undefined;
/** File providers over data/bundle.ts, built once per isolate (packs are zod-validated on first use). */
export function bundledProviders(): ProviderSet {
  return (cachedProviders ??= createFileProviders(bundle));
}

/**
 * TODO(wire): replace with the Briefing agent (branching task) once it lands. Until then a
 * deterministic template built from the packs, so game/new always returns a valid briefing.
 */
export function stubBriefing(ctx: GameContext, question: string): Briefing {
  const { company, country, industry } = ctx;
  const name = company.identity.name;
  return {
    headline: `${name} considers entering ${country.name} (${industry.name})`,
    narrative: `${question} This briefing is generated from the data packs: ${company.meta.label} company profile, ${country.meta.label} country pack, ${industry.meta.label} industry pack.`,
    sections: [
      { id: "company", title: "Company", bullets: [company.identity.description.value] },
      { id: "market", title: `Market: ${industry.name}`, bullets: [industry.description] },
    ],
    keyUncertainties: [],
    companyFit: {
      strengths: company.capabilities.map((c) => c.value),
      constraints: company.constraints.map((c) => c.value),
    },
  };
}

/** The request's belief state, else the named profile's stored belief state, else none (generic). */
function beliefFor(req: { profileId?: string; belief?: LeadershipBeliefState }, ctx: GameContext): LeadershipBeliefState | undefined {
  if (req.belief) return req.belief;
  if (!req.profileId) return undefined;
  const p = orgKnowledgeFor(ctx.company.meta.id)?.profiles.find((x) => x.id === req.profileId);
  if (!p) throw new ApiHttpError(400, "invalid_request", `Unknown leadership profile "${req.profileId}"`);
  return p.belief;
}

const invalidContext = (message: string) => new ApiHttpError(400, "invalid_context", message);

/**
 * `resolveContext` for request input: only the caller's mistakes (unknown ids, a bad uploaded company)
 * become 400 invalid_context. A DataError from a corrupt bundled pack is a server fault and propagates (500).
 */
export function resolveRequestContext(ref: GameContextRef, providers: ProviderSet): GameContext {
  let upload: unknown = ref.companyJson;
  if (upload !== undefined) {
    try {
      if (typeof upload === "string") {
        try {
          upload = JSON.parse(upload);
        } catch (e) {
          throw new DataError(`Uploaded company JSON is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      parseCompanyProfile(upload, "uploaded company profile");
    } catch (e) {
      if (e instanceof DataError) throw invalidContext(e.message);
      throw e;
    }
  } else if (ref.companyId === undefined || !providers.companies.listCompanies().includes(ref.companyId)) {
    throw invalidContext(`Unknown company "${ref.companyId}". Known: ${providers.companies.listCompanies().join(", ")}`);
  }
  if (!providers.countries.listCountries().includes(ref.countryCode)) {
    throw invalidContext(`Unknown country "${ref.countryCode}". Known: ${providers.countries.listCountries().join(", ")}`);
  }
  if (!providers.countries.listIndustries(ref.countryCode).includes(ref.industryId)) {
    throw invalidContext(`Unknown industry "${ref.industryId}" for country "${ref.countryCode}". Known: ${providers.countries.listIndustries(ref.countryCode).join(", ")}`);
  }
  return resolveContext(upload === undefined ? ref : { ...ref, companyJson: upload }, providers);
}

export interface FacadeOptions {
  /** Packs to serve; default: data/bundle.ts. */
  providers?: ProviderSet;
}

export function createEngineFacade(env: Env = {}, opts: FacadeOptions = {}): EngineFacade {
  // Resolved once; live-mode agents will read it when the round endpoints are wired.
  const providers = () => opts.providers ?? bundledProviders();
  // One LLM client per request (mock unless LLM_MODE=live and a key is set).
  const llmEnv = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const deps = () => ({ llm: createLlmClient(llmEnv) });

  return {
    catalog: () => buildCatalog(providers()),

    async newGame(req) {
      const context = resolveRequestContext(req.context, providers());
      const g = await newGame(context, req.seed ?? DEFAULT_SEED, req.strategicQuestion, deps());
      return { tree: g.tree, briefing: g.briefing, context };
    },

    entryPreview(req) {
      const context = resolveRequestContext(req.context, providers());
      return previewEntry(req.state, req.move, context);
    },

    entryOptions(req) {
      const context = resolveRequestContext(req.context, providers());
      return entryOptions(req.state, context);
    },
    async parseMove(req) {
      const context = resolveRequestContext(req.context, providers());
      return parseMove(req.state, req.text, context, deps());
    },
    async suggestMoves(req) {
      const context = resolveRequestContext(req.context, providers());
      return suggestMoves(req.state, context, deps());
    },
    async runRound(req) {
      const context = resolveRequestContext(req.context, providers());
      return runRound(req.node, req.move, context, { ...deps(), belief: beliefFor(req, context) });
    },
    async moreFutures(req) {
      const context = resolveRequestContext(req.context, providers());
      return moreFutures(req.node, req.move, req.reactionTree, context, { ...deps(), belief: beliefFor(req, context) }, { resampleSeed: req.resampleSeed ?? 1, previous: req.node.worlds });
    },
    async chooseWorld(req) {
      const context = resolveRequestContext(req.context, providers());
      try {
        return await chooseWorld(req.tree, req.nodeId, req.move, req.worlds, req.worldId, context, deps());
      } catch (e) {
        if (e instanceof Error && /^Unknown (world|tree node)/.test(e.message)) throw new ApiHttpError(400, "invalid_request", e.message);
        throw e;
      }
    },
    report(req) {
      const context = resolveRequestContext(req.context, providers());
      for (const id of req.pathLeafIds) if (!Object.hasOwn(req.tree.nodes, id)) throw new ApiHttpError(400, "invalid_request", `Unknown leaf "${id}"`);
      return buildReport(req.tree, req.pathLeafIds, context);
    },
    learningProfiles(req) {
      const context = resolveRequestContext(req.context, providers());
      const org = orgKnowledgeFor(context.company.meta.id);
      if (!org) return { notice: "No organisational knowledge fixture for this company; the generic selection is used.", sources: [], profiles: [] };
      return { notice: org.meta.notice, sources: org.sources, profiles: org.profiles, preparedPlans: org.preparedPlans ?? [] };
    },
    learningAnalyze(req) {
      const context = resolveRequestContext(req.context, providers());
      return analyzeForProfile(req.candidates, req.reactionTree, req.node, req.move, context, beliefFor(req, context) ?? emptyBelief());
    },
    learningFeedback(req) {
      return { belief: applyFeedback(req.belief, req.insight, req.kind, req.nodeId) };
    },
  };
}
