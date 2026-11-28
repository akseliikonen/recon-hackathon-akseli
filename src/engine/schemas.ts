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

type Issue = z.core.$ZodIssue;
type FlatIssue = { path: PropertyKey[]; message: string };

function isMissing(i: Issue): boolean {
  return i.code === "invalid_type" && /received undefined/.test(i.message);
}

/** Lower is a better guess of the branch the author meant: fewest missing keys, fewest issues, deepest path. */
function branchScore(branch: Issue[]): [number, number, number] {
  const missing = branch.filter(isMissing).length;
  const depth = Math.max(0, ...branch.map((i) => i.path.length));
  return [missing, branch.length, -depth];
}

function compareScore(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * Flattens issues; an `invalid_union` is replaced by the issues of its closest branch
 * (paths inside union branches are relative to the union). When the best branches are
 * all single type mismatches at the same spot (e.g. `number | string`), they are merged.
 */
function flattenIssues(issues: readonly Issue[], prefix: PropertyKey[]): FlatIssue[] {
  const out: FlatIssue[] = [];
  for (const issue of issues) {
    const path = [...prefix, ...issue.path];
    const branches = issue.code === "invalid_union" ? (issue as { errors?: Issue[][] }).errors : undefined;
    if (!branches || branches.length === 0) {
      out.push({ path, message: issue.message });
      continue;
    }
    const scored = branches.map((b) => ({ b, s: branchScore(b) }));
    const best = scored.reduce((m, x) => (compareScore(x.s, m.s) < 0 ? x : m)).s;
    const tied = scored.filter((x) => compareScore(x.s, best) === 0).map((x) => x.b);
    const allTypeMismatches =
      tied.length > 1 &&
      tied.every((b) => b.length === 1 && b[0].code === "invalid_type" && b[0].path.length === 0);
    if (allTypeMismatches) {
      const expected = tied.map((b) => String((b[0] as { expected?: unknown }).expected));
      const received = /received (\S+)/.exec(tied[0][0].message)?.[1];
      out.push({
        path,
        message: `Invalid input: expected ${expected.join(" | ")}${received ? `, received ${received}` : ""}`,
      });
      continue;
    }
    out.push(...flattenIssues(tied[0], path));
  }
  return out;
}

/**
 * Readable multi-line message for a validation error, one issue per line:
 * `financials.cash.value: Invalid input: expected number, received string`.
 * Union failures are unpacked to the closest branch, e.g.
 * `when.all[0].op: Invalid option: …` or `value: Invalid input: expected number | string, received boolean`.
 * Accepts a ZodError (or anything with `issues`); other errors fall back to their message.
 */
export function formatZodError(err: unknown, maxIssues = 20): string {
  const issues = (err as { issues?: Issue[] } | null)?.issues;
  if (!Array.isArray(issues)) {
    return err instanceof Error ? err.message : String(err);
  }
  const flat = flattenIssues(issues, []);
  const lines = flat.slice(0, maxIssues).map((i) => `${formatPath(i.path)}: ${i.message}`);
  if (flat.length > maxIssues) lines.push(`… and ${flat.length - maxIssues} more issue(s)`);
  return lines.join("\n");
}
export * from "./schemas/report";
