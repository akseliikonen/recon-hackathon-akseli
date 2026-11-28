// World consistency validators: "the LLM proposes; the simulation logic validates". (U7)
//
// validateProposal runs, in order:
//   whitelist/formulas (6) → visibility (4) → commitments (5) → lead_time (3) → capacity (2) → capital (1)
// Each check rejects or adjusts parts of the proposal and records why. `adjusted` is always
// safe to apply; `ok` is true only if nothing had to be rejected or adjusted (warnings allowed).
import type { Assumption, Effect, GameContext, PipelineEntry, WorldEvent, WorldState, Clock } from "../types";
import { eventTimestamp } from "./calendar";
import { applyEffects, mayWrite, nextEventId, writerAuthority, type Writer } from "./effects";
import { checkPath, getAtPath, hasOwnKey, isDerivedPath } from "./paths";
import { allRefIds, isPathVisible, visibilityClassFor, visibleRefIds, type ViewerType } from "./visibility";

export type ConsistencyRule = "capital" | "capacity" | "lead_time" | "visibility" | "commitments" | "formulas" | "whitelist";

/** The six U7 rules (+ "whitelist" for paths outside the effect whitelist / agent scope). */
export const CONSISTENCY_RULES: readonly ConsistencyRule[] = ["capital", "capacity", "lead_time", "visibility", "commitments", "formulas", "whitelist"];

export interface Violation {
  rule: ConsistencyRule;
  /** rejected = dropped; adjusted = changed to fit; warning = allowed, but relies on a stated assumption/justification. */
  severity: "rejected" | "adjusted" | "warning";
  message: string;
  path?: string;
  /** Id of the offending item (spend id, pipeline id, commitment id, ref id). */
  ref?: string;
}

export interface SpendItem {
  id: string;
  amount: number;
  purpose: string;
  kind?: "capex" | "opex" | "acquisition" | "exit" | "other";
  /** Set when the spend pays for a commitment change (exit cost); rejecting it drops the change. */
  commitmentId?: string;
}

export interface CommitmentChange {
  commitmentId: string;
  action: "cancel" | "modify";
  justification?: string;
  /** Actor id that agreed to the change (must be the counterparty). */
  agreedBy?: string;
  /** Paying an exit/breach cost makes a unilateral change consistent (counts as spend). */
  exitCost?: number;
}

/** Anything an agent (or the player's parsed move) proposes to do to the world. */
export interface Proposal {
  /** Proposing actor id; omitted or "player" = the leadership team. */
  actorId?: string;
  /** Needed only when the actor is not in the state. */
  actorType?: ViewerType;
  source?: string;
  effects: Effect[];
  /** Agent scope (allowed path patterns). */
  scope?: string[];
  /** Event / action ids this reacts to. */
  reactsTo?: string[];
  /** World-state paths the proposal's reasoning relies on. */
  observedPaths?: string[];
  /** One-off spending of company funds. */
  spend?: SpendItem[];
  /** New store openings (each costs stores × capexPerStore). */
  pipeline?: PipelineEntry[];
  commitmentChanges?: CommitmentChange[];
  assumptions?: Assumption[];
  justifications?: { leadTime?: string; capacity?: string };
}

export interface Funds {
  /** cash − committed capex + booked financing + stated financing assumptions. */
  available: number;
  used: number;
  remaining: number;
}

export interface ConsistencyResult {
  ok: boolean;
  adjusted: Proposal;
  violations: Violation[];
  funds: Funds;
}

interface Acc {
  state: WorldState;
  ctx: GameContext;
  p: Proposal;
  v: Violation[];
  funds: Funds;
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** The proposal's writer (a proposal with no actor/source/type is the player's own move). */
function writerOf(p: Proposal): Writer {
  return { actorId: p.actorId, source: p.source, actorType: p.actorType };
}

function financingAssumptions(acc: Acc): Assumption[] {
  return [...(acc.p.assumptions ?? []), ...acc.state.company.assumptions].filter((a) => a.category === "financing");
}

/** Numeric value a stated financing assumption adds (proposal assumptions only, so it isn't counted twice across rounds). */
function statedFinancing(p: Proposal): number {
  return (p.assumptions ?? []).filter((a) => a.category === "financing" && typeof a.value === "number").reduce((s, a) => s + (a.value as number), 0);
}

// --- rule 6 (+ whitelist) ----------------------------------------------------

function checkFormulas(acc: Acc): void {
  const { state, p } = acc;
  const vars = { self: p.actorId, companyId: state.meta.companyId };
  const kept: Effect[] = [];
  for (const e of p.effects) {
    const pc = checkPath(e.path, p.scope, vars);
    if (pc.ok && !mayWrite(state, pc.rule.owner, writerOf(p))) {
      acc.v.push({ rule: "whitelist", severity: "rejected", path: pc.path, message: `${pc.path} is a ${pc.rule.owner} decision; ${p.actorId ?? p.source ?? p.actorType} can't change it` });
      continue;
    }
    if (!pc.ok) {
      const derived = isDerivedPath(pc.path, state.meta.companyId);
      acc.v.push({
        rule: derived ? "formulas" : "whitelist",
        severity: "rejected",
        path: pc.path,
        message: derived
          ? `${pc.path} must follow from the state-model formulas, it can't be written directly`
          : pc.reason,
      });
      continue;
    }
    if (pc.path === "company.operating.financingQ" && typeof e.value === "number") {
      const cur = state.company.operating.financingQ;
      const inflow = e.op === "add" ? e.value : e.op === "set" ? e.value - cur : e.op === "mul" ? cur * (e.value - 1) : 0;
      if (inflow > 0) {
        const fin = financingAssumptions(acc);
        if (fin.length === 0) {
          acc.v.push({ rule: "formulas", severity: "rejected", path: pc.path, message: `financing inflow of ${fmt(inflow)} has no stated financing assumption` });
          continue;
        }
        const caps = fin.filter((a) => typeof a.value === "number").map((a) => a.value as number);
        const cap = caps.length ? caps.reduce((s, x) => s + x, 0) : Infinity;
        if (inflow > cap) {
          const value = e.op === "add" ? cap : cur + cap;
          kept.push({ ...e, op: e.op === "mul" ? "set" : e.op, value, reason: `${e.reason} [capped at the stated financing assumption]` });
          acc.v.push({ rule: "formulas", severity: "adjusted", path: pc.path, message: `financing inflow ${fmt(inflow)} capped at the stated assumption ${fmt(cap)}` });
          continue;
        }
      }
    }
    kept.push(e);
  }
  p.effects = kept;
  if (p.spend) {
    p.spend = p.spend.filter((s) => {
      if (Number.isFinite(s.amount) && s.amount > 0) return true;
      acc.v.push({ rule: "formulas", severity: "rejected", ref: s.id, message: `spend "${s.purpose}" has a nonsensical amount ${s.amount}` });
      return false;
    });
  }
  // Negative/zero stores or capex would create money and free up capacity out of nothing.
  if (p.pipeline) {
    p.pipeline = p.pipeline.filter((e) => {
      if (Number.isInteger(e.stores) && e.stores >= 1 && Number.isFinite(e.capexPerStore) && e.capexPerStore > 0) return true;
      acc.v.push({ rule: "formulas", severity: "rejected", ref: e.id, message: `pipeline entry ${e.id} has invalid stores (${e.stores}) or capex per store (${e.capexPerStore})` });
      return false;
    });
  }
}

// --- rule 4 ----------------------------------------------------------------

function checkVisibility(acc: Acc): void {
  const { state, p } = acc;
  // The leadership sees everything about its own company; every other proposer is checked.
  if (writerAuthority(state, writerOf(p)) === "player") return;
  const viewerId = p.actorId ?? p.source ?? "";
  const type: ViewerType | undefined =
    (hasOwnKey(state.actors, viewerId) ? state.actors[viewerId].type : undefined) ?? p.actorType ?? (viewerId === "model" ? "white" : "public");
  const cls = visibilityClassFor(type, viewerId, state);
  if (cls === "full") return;
  const visible = visibleRefIds(type, viewerId, state);
  const known = allRefIds(state);
  const refs = p.reactsTo ?? [];
  const badRefs = refs.filter((id) => known.has(id) && !visible.has(id));
  const paths = p.observedPaths ?? [];
  const badPaths = paths.filter((path) => !isPathVisible(cls, viewerId, path, state));
  if (badRefs.length === 0 && badPaths.length === 0) return;

  const goodCount = refs.length - badRefs.length + (paths.length - badPaths.length);
  const what = [...badRefs.map((r) => `event ${r}`), ...badPaths.map((x) => `path ${x}`)].join(", ");
  if (goodCount === 0) {
    acc.v.push({ rule: "visibility", severity: "rejected", ref: badRefs[0], path: badPaths[0], message: `${viewerId || p.actorType} can't observe ${what}; reaction dropped` });
    p.effects = [];
    if (p.reactsTo) p.reactsTo = [];
    if (p.observedPaths) p.observedPaths = [];
    if (p.spend) p.spend = [];
    if (p.pipeline) p.pipeline = [];
    if (p.commitmentChanges) p.commitmentChanges = [];
    return;
  }
  acc.v.push({ rule: "visibility", severity: "adjusted", message: `${viewerId || p.actorType} can't observe ${what}; references removed` });
  if (p.reactsTo) p.reactsTo = refs.filter((id) => !badRefs.includes(id));
  if (p.observedPaths) p.observedPaths = paths.filter((x) => !badPaths.includes(x));
}

// --- rule 5 ----------------------------------------------------------------

function activeCommitmentsOf(state: WorldState) {
  const r = state.meta.round;
  return state.company.commitments.filter((c) => c.status === "active" && (c.untilRound === undefined || c.untilRound >= r));
}

function checkCommitments(acc: Acc): void {
  const { state, ctx, p } = acc;
  const active = activeCommitmentsOf(state);

  if (p.commitmentChanges) {
    const kept: CommitmentChange[] = [];
    for (const ch of p.commitmentChanges) {
      const c = active.find((x) => x.id === ch.commitmentId);
      if (!c) {
        kept.push(ch); // not (or no longer) binding
        continue;
      }
      const agreed = c.counterpartyId !== undefined && (ch.agreedBy === c.counterpartyId);
      if (agreed) {
        kept.push(ch);
      } else if (ch.exitCost !== undefined && ch.exitCost > 0) {
        kept.push(ch);
        p.spend = [...(p.spend ?? []), { id: `exit-${c.id}`, amount: ch.exitCost, purpose: `Exit cost: ${c.description}`, kind: "exit", commitmentId: c.id }];
      } else {
        acc.v.push({
          rule: "commitments",
          severity: "rejected",
          ref: c.id,
          message: `commitment "${c.description}" stays in force${c.untilRound !== undefined ? ` until round ${c.untilRound}` : ""}: no counterparty agreement or exit cost`,
        });
      }
    }
    p.commitmentChanges = kept;
  }

  // Bounds in commitment terms: "min:<path>" / "max:<path>".
  const bounds: { path: string; kind: "min" | "max"; value: number; id: string }[] = [];
  for (const c of active) {
    for (const [k, val] of Object.entries(c.terms ?? {})) {
      const m = /^(min|max):(.+)$/.exec(k);
      if (m && typeof val === "number") bounds.push({ kind: m[1] as "min" | "max", path: m[2], value: val, id: c.id });
    }
  }
  if (bounds.length === 0 || p.effects.length === 0) return;
  const dry = applyEffects(state, p.effects, ctx, { actorId: p.actorId, source: p.source ?? "player", logConsistency: false });
  for (const b of bounds) {
    const touched = dry.applied.some((e) => e.path === b.path);
    if (!touched) continue;
    const before = getAtPath(state, b.path);
    const after = getAtPath(dry.state, b.path);
    if (typeof after !== "number" || typeof before !== "number") continue;
    const breaks = b.kind === "min" ? after < b.value : after > b.value;
    if (!breaks) continue;
    const beforeOk = b.kind === "min" ? before >= b.value : before <= b.value;
    const vars = { self: p.actorId, companyId: state.meta.companyId };
    p.effects = p.effects.filter((e) => checkPath(e.path, undefined, vars).path !== b.path);
    if (beforeOk) p.effects.push({ path: b.path, op: "set", value: b.value, reason: `Held at ${b.kind} ${b.value} by commitment ${b.id}` });
    acc.v.push({ rule: "commitments", severity: "adjusted", path: b.path, ref: b.id, message: `${b.path} would be ${after}, commitment ${b.id} requires ${b.kind} ${b.value}` });
  }
}

// --- rule 3 ----------------------------------------------------------------

function checkLeadTime(acc: Acc): void {
  const { state, ctx, p } = acc;
  if (!p.pipeline?.length) return;
  const lead = Math.max(0, Math.ceil(ctx.industry.levers.openingLeadTimeQ.value));
  const round = state.meta.round;
  p.pipeline = p.pipeline.map((e) => {
    const out = { ...e };
    if (out.decidedRound < round) {
      acc.v.push({ rule: "lead_time", severity: "adjusted", ref: e.id, message: `decision for ${e.id} can't be back-dated to round ${e.decidedRound}; set to ${round}` });
      out.decidedRound = round;
    }
    const minOpen = out.decidedRound + lead;
    if (out.opensRound < minOpen) {
      if (p.justifications?.leadTime) {
        acc.v.push({ rule: "lead_time", severity: "warning", ref: e.id, message: `${e.id} opens before the ${lead}-quarter lead time; justified: ${p.justifications.leadTime}` });
      } else {
        acc.v.push({ rule: "lead_time", severity: "adjusted", ref: e.id, message: `${e.id} can't open before round ${minOpen} (lead time ${lead} quarter(s)); moved from round ${out.opensRound}` });
        out.opensRound = minOpen;
      }
    }
    return out;
  });
}

// --- rule 2 ----------------------------------------------------------------

function checkCapacity(acc: Acc): void {
  const { state, ctx, p } = acc;
  if (!p.pipeline?.length) return;
  const k = state.company.kpis;
  const existing = k.storesOpen + Math.max(k.storesPipeline, state.company.pipeline.reduce((s, e) => s + e.stores, 0));
  const capNow = state.company.operating.logisticsCapacityStores;
  // Only the company's own operational change (its move / internal operations) adds capacity;
  // an outside actor writing the field can't make an expansion consistent.
  const capEffects = writerAuthority(state, writerOf(p)) !== "external" ? p.effects.filter((e) => e.path === "company.operating.logisticsCapacityStores") : [];
  const capAfter = capEffects.length
    ? (getAtPath(applyEffects(state, capEffects, ctx, { actorId: p.actorId, source: p.source ?? "player", logConsistency: false }).state, "company.operating.logisticsCapacityStores") as number)
    : capNow;
  const requested = p.pipeline.reduce((s, e) => s + e.stores, 0);
  if (existing + requested <= capAfter) return;
  if (p.justifications?.capacity) {
    acc.v.push({ rule: "capacity", severity: "warning", message: `${existing + requested} stores exceed logistics capacity ${capAfter}; justified: ${p.justifications.capacity}` });
    return;
  }
  let room = Math.max(0, capAfter - existing);
  const kept: PipelineEntry[] = [];
  for (const e of p.pipeline) {
    const n = Math.min(e.stores, room);
    room -= n;
    if (n === e.stores) kept.push(e);
    else if (n > 0) {
      kept.push({ ...e, stores: n });
      acc.v.push({ rule: "capacity", severity: "adjusted", ref: e.id, message: `${e.id} trimmed from ${e.stores} to ${n} stores: logistics capacity ${capAfter}, ${existing} already open/planned` });
    } else {
      acc.v.push({ rule: "capacity", severity: "rejected", ref: e.id, message: `${e.id} dropped: no logistics capacity left (${capAfter}) without an operational change` });
    }
  }
  p.pipeline = kept;
}

// --- rule 1 ----------------------------------------------------------------

function checkCapital(acc: Acc): void {
  const { state, p } = acc;
  const k = state.company.kpis;
  const base = k.cash - k.capexCommitted + Math.max(0, state.company.operating.financingQ);
  const stated = statedFinancing(p);
  let remaining = base + stated;
  acc.funds.available = remaining;
  let used = 0;
  const spentIds = new Set<string>([...state.company.commitments.map((c) => c.id), ...state.company.pipeline.map((e) => e.id)]);
  const droppedCommitments = new Set<string>();

  const take = (amount: number) => {
    remaining -= amount;
    used += amount;
  };

  if (p.spend) {
    const kept: SpendItem[] = [];
    for (const s of p.spend) {
      if (spentIds.has(s.id)) {
        acc.v.push({ rule: "capital", severity: "rejected", ref: s.id, message: `"${s.purpose}" (${s.id}) is already committed; the same capital can't be spent twice` });
        continue;
      }
      if (s.amount > remaining) {
        acc.v.push({ rule: "capital", severity: "rejected", ref: s.id, message: `"${s.purpose}" needs ${fmt(s.amount)} but only ${fmt(Math.max(0, remaining))} is uncommitted` });
        if (s.commitmentId) droppedCommitments.add(s.commitmentId);
        continue;
      }
      spentIds.add(s.id);
      take(s.amount);
      kept.push(s);
    }
    p.spend = kept;
  }

  if (p.pipeline) {
    const kept: PipelineEntry[] = [];
    for (const e of p.pipeline) {
      if (spentIds.has(e.id)) {
        acc.v.push({ rule: "capital", severity: "rejected", ref: e.id, message: `pipeline entry ${e.id} is already funded` });
        continue;
      }
      const cost = e.stores * e.capexPerStore;
      if (cost <= remaining) {
        take(cost);
        kept.push(e);
      } else {
        const n = e.capexPerStore > 0 ? Math.floor(Math.max(0, remaining) / e.capexPerStore) : 0;
        if (n > 0) {
          take(n * e.capexPerStore);
          kept.push({ ...e, stores: n });
          acc.v.push({ rule: "capital", severity: "adjusted", ref: e.id, message: `${e.id} trimmed from ${e.stores} to ${n} stores: uncommitted cash covers only ${n}` });
        } else {
          acc.v.push({ rule: "capital", severity: "rejected", ref: e.id, message: `${e.id} dropped: ${fmt(cost)} capex but no uncommitted cash` });
        }
      }
      spentIds.add(e.id);
    }
    p.pipeline = kept;
  }

  p.effects = p.effects.filter((e) => {
    if (e.path !== "company.operating.acquisitionsQ" || typeof e.value !== "number") return true;
    const cur = state.company.operating.acquisitionsQ;
    const outflow = e.op === "add" ? e.value : e.op === "set" ? e.value - cur : cur * (e.value - 1);
    if (outflow <= 0) return true;
    if (outflow > remaining) {
      acc.v.push({ rule: "capital", severity: "rejected", path: e.path, message: `acquisition outflow ${fmt(outflow)} exceeds uncommitted cash ${fmt(Math.max(0, remaining))}` });
      return false;
    }
    take(outflow);
    return true;
  });

  if (droppedCommitments.size && p.commitmentChanges) {
    p.commitmentChanges = p.commitmentChanges.filter((c) => !droppedCommitments.has(c.commitmentId));
  }
  if (stated > 0 && used > base) {
    acc.v.push({ rule: "capital", severity: "warning", message: `spending ${fmt(used)} relies on the stated financing assumption (${fmt(stated)}) beyond uncommitted cash ${fmt(base)}` });
  }
  acc.funds.used = used;
  acc.funds.remaining = remaining;
}

// ---------------------------------------------------------------------------

/** Interface contract: validate an LLM/agent/player proposal against the world (U7). */
export function validateProposal(state: WorldState, proposal: Proposal, ctx: GameContext): ConsistencyResult {
  const acc: Acc = { state, ctx, p: structuredClone(proposal), v: [], funds: { available: 0, used: 0, remaining: 0 } };
  checkFormulas(acc);
  checkVisibility(acc);
  checkCommitments(acc);
  checkLeadTime(acc);
  checkCapacity(acc);
  checkCapital(acc);
  return { ok: !acc.v.some((x) => x.severity !== "warning"), adjusted: acc.p, violations: acc.v, funds: acc.funds };
}

export interface LogOptions {
  round?: number;
  wave?: number;
  source?: string;
  actorId?: string;
  clock?: Clock;
}

/** Appends one "consistency" event listing the violations ("log why"). Never mutates `state`. */
export function logViolations(state: WorldState, violations: readonly Violation[], opts: LogOptions = {}): WorldState {
  const draft = structuredClone(state);
  if (violations.length === 0) return draft;
  const round = opts.round ?? state.meta.round;
  const wave = opts.wave ?? 0;
  const event: WorldEvent = {
    id: nextEventId(state, round, wave),
    round,
    wave,
    source: opts.source ?? "model",
    type: "consistency",
    title: `Consistency: ${violations.length} issue(s)${opts.actorId ? ` in ${opts.actorId}'s proposal` : ""}`,
    description: violations.map((v) => `[${v.rule}/${v.severity}] ${v.message}`).join("\n"),
    effects: [],
    evidence: [],
    timestamp: eventTimestamp(state.meta, round, opts.clock),
    ...(opts.actorId ? { actorId: opts.actorId } : {}),
    visibility: "private",
  };
  draft.eventLog.push(event);
  return draft;
}
