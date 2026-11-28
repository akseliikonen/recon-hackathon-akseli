// The API surface the UI needs. Mirrors PROMPT §11 as amended by PROMPT_UPDATE U11.
// Screens only ever talk to a `ReconApi`; `fake.ts` implements it for now and a later
// task swaps in the real HTTP / in-browser router implementation (see client.ts).
import type {
  AnalystOpportunity,
  Assumption,
  Briefing,
  Confidence,
  EntryOptions,
  FutureWorld,
  GameContext,
  GameContextRef,
  GameTree,
  Move,
  Opportunity,
  PackMeta,
  ReactionTree,
  Report,
  RoundResult,
  TreeNode,
  WorldState,
} from "../../engine/types";

/** Where the calls are served from. "mock-in-browser" shows the `MOCK · IN-BROWSER` badge. */
export type ApiMode = "api" | "mock-in-browser";

/** Number of facts per confidence level in a pack (Start screen data-confidence labels). */
export type ConfidenceCounts = Record<Confidence, number>;

export interface CatalogEntry {
  id: string;
  name: string;
  /** PackMeta.label: curated | ai_generated_draft. */
  label: PackMeta["label"];
  version: string;
  /** ISO date. */
  updatedAt: string;
  description?: string;
  /** Optional: fact counts by confidence. The UI hides the bar when absent. */
  confidence?: ConfidenceCounts;
}

export interface CatalogCompany extends CatalogEntry {
  homeCountry?: string;
  /** One-line scale summary, e.g. "148 stores · 3 home markets". */
  summary?: string;
  /** U1: prefills the strategic question. */
  defaultStrategicQuestion?: string;
}

export interface CatalogCountry extends CatalogEntry {
  countryCode: string;
  currency?: string;
  industries: (CatalogEntry & { industryId: string })[];
}

/** GET /api/catalog */
export interface Catalog {
  companies: CatalogCompany[];
  countries: CatalogCountry[];
}

/** POST /api/game/new */
export interface NewGameRequest {
  context: GameContextRef;
  seed?: number | string;
  /** U1: stored in meta.strategicQuestion. */
  strategicQuestion?: string;
}

export interface NewGameResult {
  /** Root node = World State 0. */
  tree: GameTree;
  briefing: Briefing;
  /**
   * The resolved packs behind World State 0. The Briefing screen (the World State 0
   * inspector) renders facts with their confidence/provenance from here.
   * NOTE for the real implementation: `resolveContext(ref, providers)` output.
   */
  context: GameContext;
}

/** POST /api/game/entry-options */
export interface EntryOptionsRequest {
  state: WorldState;
  context: GameContextRef;
}

/** One quarter of the year-1 preview. Money in the game currency. */
export interface EntryPreviewQuarter {
  quarterLabel: string;
  storesOpen: number;
  storesOpening: number;
  capex: number;
  revenue: number;
  ebit: number;
  /** Cash at the end of the quarter. */
  cashEnd: number;
}

/**
 * Live year-1 capex/cash preview on Entry setup (PROMPT §12 screen 3).
 * TODO(wire to the engine): the real preview is
 * `applyMove(state, move, ctx, { applyEffects })`, then four times
 * `advanceQuarter → expireTemporaryEffects → runScheduledActions`, with no actor reactions.
 * (`recomputeDerived` alone neither books cash nor moves time, so it is not enough.)
 */
export interface EntryPreview {
  quarters: EntryPreviewQuarter[];
  totals: {
    capexYear1: number;
    /**
     * The year-1 capex envelope chosen in "Budget & pace" (undefined until chosen).
     * A budget line, not cash: it is only compared with `capexYear1` (over-envelope warning).
     */
    capexEnvelope?: number;
    /** The company's cash stock before the move: `state.company.kpis.cash`. Never the envelope. */
    cashStart: number;
    cashEndYear1: number;
    /** Lowest end-of-quarter cash in year 1. */
    cashLow: number;
    storesEndYear1: number;
    revenueYear1: number;
    ebitYear1: number;
    /** 0..1.5; > 1 = the home market slips. */
    peakHomeMarketStrain: number;
  };
  /** Feasibility warnings; never blocking (PROMPT §4.3). */
  warnings: string[];
  /** Assumptions the numbers rest on. */
  assumptions: Assumption[];
}

export interface EntryPreviewRequest {
  state: WorldState;
  move: Move;
  context: GameContextRef;
}

/** POST /api/move/parse */
export interface ParseMoveRequest {
  state: WorldState;
  text: string;
  context: GameContextRef;
}

export interface ParseMoveResult {
  move: Move;
  /** "I understood this as: …" */
  interpretation: string;
  warnings: string[];
  /** U2: listed for the user instead of silently invented. */
  requiredAssumptions: Assumption[];
}

/** POST /api/move/suggest */
export interface SuggestMovesRequest {
  state: WorldState;
  context: GameContextRef;
}

export interface SuggestMovesResult {
  /** 3–5 moves across different postures. */
  moves: Move[];
  opportunities: (Opportunity | AnalystOpportunity)[];
}

/** POST /api/round/run */
export interface RunRoundRequest {
  node: TreeNode;
  move: Move;
  context: GameContextRef;
}

/** POST /api/round/more: re-sample from the same reaction tree (cheap). */
export interface MoreFuturesRequest extends RunRoundRequest {
  reactionTree: ReactionTree;
  resampleSeed?: number | string;
}

/** POST /api/round/choose */
export interface ChooseWorldRequest {
  tree: GameTree;
  nodeId: string;
  move: Move;
  worlds: FutureWorld[];
  /** "worst" = the Critical Risk world. */
  worldId: string | "worst";
  context: GameContextRef;
}

export interface ChooseWorldResult {
  /** The tree with the new child added (existing nodes unchanged except parent.childIds). */
  tree: GameTree;
  childNode: TreeNode;
  opportunities: Opportunity[];
  suggestedMoves: Move[];
}

/** POST /api/report */
export interface ReportRequest {
  tree: GameTree;
  pathLeafIds: string[];
  context: GameContextRef;
}

/**
 * Every call the frontend makes. All methods reject with an `ApiError` on failure.
 * Honesty rule (U4): no field or label here is called "probability".
 */
export interface ReconApi {
  catalog(): Promise<Catalog>;
  newGame(req: NewGameRequest): Promise<NewGameResult>;
  entryOptions(req: EntryOptionsRequest): Promise<EntryOptions>;
  /** Not in PROMPT §11; see EntryPreview. */
  entryPreview(req: EntryPreviewRequest): Promise<EntryPreview>;
  parseMove(req: ParseMoveRequest): Promise<ParseMoveResult>;
  suggestMoves(req: SuggestMovesRequest): Promise<SuggestMovesResult>;
  /** → { worlds, mechanisms, trajectoryStats, agentTrace, warnings, reactionTree } */
  runRound(req: RunRoundRequest): Promise<RoundResult>;
  moreFutures(req: MoreFuturesRequest): Promise<RoundResult>;
  chooseWorld(req: ChooseWorldRequest): Promise<ChooseWorldResult>;
  report(req: ReportRequest): Promise<Report>;
}

/** Error shape of the API: `{ error, details }` with a status code (PROMPT §11). */
export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;
  constructor(message: string, status = 500, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}
