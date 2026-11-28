/**
 * zod schemas for all data files, world state and LLM/agent outputs.
 * Every schema is named `<Name>Schema`; `types.ts` exports `<Name>` = z.infer of it.
 * Split over `./schemas/*.ts`; import from here ("src/engine/schemas").
 *
 * Map to the spec (PROMPT.md §n, PROMPT_UPDATE.md Un; U wins on conflicts):
 *
 * common.ts
 *   Confidence, Provenance, factOf/Fact*, Evidence, Assumption ......... §2 P0, §4.2, §4.6; U1, U8
 *   PackMeta, SourceRef ................................................ §5.1
 *   ActorPosture, MovePosture, ActorType, AgentGroup, VisibilityClass ... §4.1, §4.3; U3
 *   Phase, ChannelId, Plausibility, Objective ........................... §1, §2; U3 wants, U4
 * effects.ts
 *   Effect(Op), WorldEvent(Type), ActorAction, TemporaryEffect ......... §4.2
 *   Commitment ......................................................... U7
 * move.ts
 *   LeverId, LeverAction, LeverParamValue, MoveSource, Move ............ §4.3; U2
 * conditions.ts
 *   Comparator, ConditionExpr, OpportunityTemplate, TriggerRule ......... §8
 *   ActorTrigger ....................................................... U3 triggers
 * world.ts
 *   Kpis, KpiKey, HomeKpis, CompanyOperating, Footprint/PipelineEntry ... §4.1, §9
 *   CompanyStrategy/State, MarketState, ActorState, EnvironmentState ... §4.1; U3
 *   Opportunity, Tripwire ............................................... §4.6, §8
 *   RoundDigest ........................................................ §4.1 memory
 *   CausalStep, Mechanism .............................................. U5, U4
 *   WorldMeta, WorldState .............................................. §4.1; U1, U5, U7
 * packs.ts
 *   ActorDef, CompetitorDef, CustomerSegmentDef, PartnerDef, ActionDef . §5.1, §6; U3
 *   EffectTemplate, ClampRule, BaseRate, SurpriseDef, SeasonEntry ...... §4.2, §5.1, §10
 *   EntryModeDef, PositioningPreset .................................... §2 P1, §4.3
 *   LeverParams, Awareness/Nps/Online/B2b/Margin/ModelParams ........... §4.3, §9
 *   RegulationItem, IndustryPack ....................................... §5.1
 *   CityDef, Analogy, CountryPack ...................................... §5.1, §2 P0
 *   NamedFact, InternalPriority, CompanyProfile ........................ §5.2
 * futures.ts
 *   ReactionOption, ActorReaction, ReactionTree(Entry), SurpriseCandidate  U4 step 1
 *   Trajectory, TrajectoryStats, KpiBand, KpiDistribution .............. U4 step 2
 *   SelectionScores, FutureWorld, Outcome (= FutureWorld) .............. U4 step 4, U5 (overrides §4.4)
 *   StateDiff, TreeNode, GameTree ...................................... §4.5; U5, U6
 * agents.ts
 *   AgentTraceStep ..................................................... §7
 *   DirectorActivation, ActorAgentOutput ............................... §6, §7; U3, U4
 *   AnalystOpportunity, AnalystSuggest, AnalystParse ................... §6, §8; U2
 *   PatternDiscovery, ScenarioNarratives ............................... U4 steps 3–4
 *   RedTeam, Scribe, Briefing, ResearchOutput .......................... §6
 *   EmergentSurprise, EnvironmentOutput ................................ §6
 * api.ts
 *   GameContextRef ..................................................... interface contract
 *   EntryDecision, EntryOptions ........................................ §2 P1
 *   RoundResult ........................................................ §11; U11
 *   Compare, Memo, Report .............................................. §2 P3; U8
 */
import type { z } from "zod";

export * from "./schemas/common";
export * from "./schemas/effects";
export * from "./schemas/move";
export * from "./schemas/conditions";
export * from "./schemas/world";
export * from "./schemas/packs";
export * from "./schemas/futures";
export * from "./schemas/agents";
export * from "./schemas/api";

function formatPath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) return "(root)";
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out === "" ? String(seg) : `.${String(seg)}`;
  }
  return out;
}

/**
 * Readable multi-line message for a validation error, one issue per line:
 * `financials.cash.value: Invalid input: expected number, received string`.
 * Accepts a ZodError (or anything with `issues`); other errors fall back to their message.
 */
export function formatZodError(err: unknown, maxIssues = 20): string {
  const issues = (err as { issues?: z.core.$ZodIssue[] } | null)?.issues;
  if (!Array.isArray(issues)) {
    return err instanceof Error ? err.message : String(err);
  }
  const lines = issues.slice(0, maxIssues).map((i) => `${formatPath(i.path)}: ${i.message}`);
  if (issues.length > maxIssues) lines.push(`… and ${issues.length - maxIssues} more issue(s)`);
  return lines.join("\n");
}
