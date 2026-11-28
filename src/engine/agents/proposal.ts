// Agent output → consistency Proposal (world/consistency.ts), and the Director's deterministic
// "numbers win" screen over reaction options (U7: the LLM proposes, the simulation validates).
import { validateProposal, type Proposal, type SpendItem, type Violation } from "../world/consistency";
import { hasOwnKey } from "../world/paths";
import type { ViewerType } from "../world/visibility";
import type { Assumption, Effect, GameContext, PipelineEntry, ReactionOption, ReactionTreeEntry, WorldState } from "../types";

/** Money-flow paths whose increase is company spending (one-off or per round × duration). */
const SPEND_PATHS: Record<string, SpendItem["kind"]> = {
  "company.operating.extraCostsQ": "opex",
  "company.operating.marketingQ": "opex",
  "company.operating.acquisitionsQ": "acquisition",
};

export interface ProposalMeta {
  /** Acting actor (omit / "player" for the leadership team). */
  actorId?: string;
  actorType?: ViewerType;
  /** Agent id that produced it (consistency uses it to decide who is the company). */
  source: string;
  scope?: readonly string[];
  /** Explicit extra spend / pipeline (e.g. from a parsed move). */
  spend?: SpendItem[];
  pipeline?: PipelineEntry[];
  assumptions?: Assumption[];
  /** World-state paths the reasoning relies on (visibility rule). */
  observedPaths?: string[];
}

/** Increase in a money-flow path caused by one effect, over its whole duration. */
function spendOf(state: WorldState, e: Effect): number {
  if (typeof e.value !== "number" || !(e.path in SPEND_PATHS)) return 0;
  const field = e.path.split(".")[2] as keyof WorldState["company"]["operating"];
  const cur = Number(state.company.operating[field] ?? 0);
  const delta = e.op === "add" ? e.value : e.op === "set" ? e.value - cur : e.op === "mul" ? cur * (e.value - 1) : 0;
  return delta > 0 ? delta * (e.durationRounds ?? 1) : 0;
}

/** Spend item id for effect `i` of option/proposal `id` (screenOption uses it to drop the effect). */
export function spendIdFor(id: string, i: number): string {
  return `spend-${id}-${i}`;
}

/**
 * Agent option → Proposal. For company-side actors (internal departments, the player), increases
 * of money flows are expressed as `spend` items so the U7 capital rule can check them against
 * uncommitted cash. External counterparties' charges (fees, rents) are not company decisions and
 * are not turned into spend.
 */
export function toProposal(state: WorldState, option: Pick<ReactionOption, "id" | "effects" | "reactsTo" | "assumptions" | "title"> & { actorId?: string }, meta: ProposalMeta): Proposal {
  const actorId = meta.actorId ?? option.actorId;
  const type: ViewerType | undefined = meta.actorType ?? (actorId && hasOwnKey(state.actors, actorId) ? state.actors[actorId].type : undefined);
  const companySide = !actorId || actorId === "player" || type === "internal";
  const derived: SpendItem[] = [];
  if (companySide) {
    option.effects.forEach((e, i) => {
      const amount = spendOf(state, e);
      if (amount > 0) derived.push({ id: spendIdFor(option.id, i), amount, purpose: option.title || e.reason, kind: SPEND_PATHS[e.path] });
    });
  }
  const spend = [...derived, ...(meta.spend ?? [])];
  const assumptions = [...(option.assumptions ?? []), ...(meta.assumptions ?? [])];
  return {
    ...(actorId ? { actorId } : {}),
    ...(type ? { actorType: type } : {}),
    source: meta.source,
    effects: structuredClone(option.effects),
    ...(meta.scope ? { scope: [...meta.scope] } : {}),
    ...(option.reactsTo?.length ? { reactsTo: [...option.reactsTo] } : {}),
    ...(meta.observedPaths?.length ? { observedPaths: [...meta.observedPaths] } : {}),
    ...(spend.length ? { spend } : {}),
    ...(meta.pipeline?.length ? { pipeline: structuredClone(meta.pipeline) } : {}),
    ...(assumptions.length ? { assumptions } : {}),
  };
}

export interface ScreenedOption {
  option: ReactionOption;
  violations: Violation[];
  /** False when every effect had to be dropped from an option that had effects. */
  usable: boolean;
}

/**
 * Validates one option against the world (whitelist, visibility, capital, ...) and returns an
 * adjusted copy: effects dropped by the validator, and effects whose spend item was rejected.
 */
export function screenOption(state: WorldState, option: ReactionOption, game: GameContext, meta: ProposalMeta): ScreenedOption {
  const proposal = toProposal(state, option, meta);
  const res = validateProposal(state, proposal, game);
  const derivedIds = new Set((proposal.spend ?? []).map((s) => s.id));
  const keptSpend = new Set((res.adjusted.spend ?? []).map((s) => s.id));
  const keptEffects = res.adjusted.effects;
  const effects = option.effects.filter((e, i) => {
    const sid = spendIdFor(option.id, i);
    if (derivedIds.has(sid) && !keptSpend.has(sid)) return false;
    return keptEffects.some((k) => k.path === e.path && k.op === e.op && k.value === e.value);
  });
  const out: ReactionOption = { ...option, effects };
  if (option.reactsTo) {
    if (res.adjusted.reactsTo?.length) out.reactsTo = res.adjusted.reactsTo;
    else delete out.reactsTo;
  }
  return { option: out, violations: res.violations, usable: option.effects.length === 0 || effects.length > 0 };
}

export interface ScreenResult {
  entries: ReactionTreeEntry[];
  rejections: { actorId: string; optionId: string; reason: string }[];
  violations: { actorId: string; optionId: string; violation: Violation }[];
}

/** Director "numbers win" screen over a wave's reaction-tree entries (deterministic). */
export function screenReactionEntries(state: WorldState, entries: readonly ReactionTreeEntry[], game: GameContext, scopes?: Record<string, readonly string[]>): ScreenResult {
  const rejections: ScreenResult["rejections"] = [];
  const violations: ScreenResult["violations"] = [];
  const out = entries.map((entry) => {
    const options = entry.options.map((o) => {
      const s = screenOption(state, o, game, { actorId: entry.actorId, source: entry.agentId, scope: scopes?.[entry.agentId] });
      for (const v of s.violations) violations.push({ actorId: entry.actorId, optionId: o.id, violation: v });
      if (!s.usable) rejections.push({ actorId: entry.actorId, optionId: o.id, reason: s.violations.map((v) => v.message).join("; ") || "inconsistent with the world state" });
      return s.option;
    });
    return { ...entry, options };
  });
  return { entries: out, rejections, violations };
}
