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
import { NotImplementedError } from "./errors";
import { readEnv } from "./env";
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
  const resolvedEnv = readEnv(env);
  const providers = () => opts.providers ?? bundledProviders();
  void resolvedEnv;

  return {
    catalog: () => buildCatalog(providers()),

    newGame(req) {
      const context = resolveRequestContext(req.context, providers());
      const state = buildInitialState(context, req.seed ?? DEFAULT_SEED, req.strategicQuestion);
      return {
        tree: createRoot(state),
        briefing: stubBriefing(context, state.meta.strategicQuestion),
        context,
      };
    },

    entryPreview(req) {
      const context = resolveRequestContext(req.context, providers());
      return previewEntry(req.state, req.move, context);
    },

    // TODO(wire): entry options builder (decisions + defaults) from the packs.
    entryOptions: () => {
      throw new NotImplementedError("POST /api/game/entry-options");
    },
    // TODO(wire): Analyst parse (mock/live) -> { move, interpretation, warnings, requiredAssumptions }.
    parseMove: () => {
      throw new NotImplementedError("POST /api/move/parse");
    },
    // TODO(wire): Analyst suggest + detectOpportunities.
    suggestMoves: () => {
      throw new NotImplementedError("POST /api/move/suggest");
    },
    // TODO(wire): round orchestrator (reaction tree -> sampling -> selection).
    runRound: () => {
      throw new NotImplementedError("POST /api/round/run");
    },
    // TODO(wire): resample from the same reaction tree.
    moreFutures: () => {
      throw new NotImplementedError("POST /api/round/more");
    },
    // TODO(wire): branching (chooseWorld -> child node, opportunities, suggested moves).
    chooseWorld: () => {
      throw new NotImplementedError("POST /api/round/choose");
    },
    // TODO(wire): report builder (compare + memo + markdown).
    report: () => {
      throw new NotImplementedError("POST /api/report");
    },
  };
}
