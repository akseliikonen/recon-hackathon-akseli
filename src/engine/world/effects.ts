// Deterministic effect application. (PROMPT §4.2; U7 "reject or adjust, and log why")
//
// applyEffects: whitelist + scope check → value/op validation → pack clamps (per single
// effect) → hard bounds → write → temporary-effect bookkeeping → one WorldEvent with the
// applied effects (+ one "consistency" event listing rejections/clamps) → optional
// injected recompute hook. Never mutates its input.
//
// applyEffects enforces paths, ops, values and bounds only. The U7 money rules (capital can't
// be spent twice, financing needs a stated assumption, capacity, lead times, visibility of what
// an actor reacts to) are checked by world/consistency.ts `validateProposal`, which callers run
// on LLM/agent proposals BEFORE applying `adjusted.effects` here.
//
// Event visibility: unless `visibility` is given, an event that touches any path hidden from the
// public (company internals, actors' private fields) is "private" (U3), so outsiders never see
// its title/description; only the company (internal) and the acting actor do.
import { ActorPostureSchema } from "../schemas";
import type {
  ActorType,
  ClampRule,
  Clock,
  Effect,
  Evidence,
  GameContext,
  TemporaryEffect,
  WorldEvent,
  WorldEventType,
  WorldState,
} from "../types";
import { eventTimestamp } from "./calendar";
import { checkPath, getAtPath, hasOwnKey, hasParent, matchPattern, matchRule, setAtPath, splitPath, type PathRule, type PathVars } from "./paths";
import { describeEffect, describeEffects } from "./describe";
import { isPathVisible } from "./visibility";

/** Injected derived-KPI recompute (the state model's `recomputeDerived`). */
export type RecomputeFn = (state: WorldState, ctx: GameContext) => WorldState;

export interface ApplyOptions {
  /** agentId | "player" | "surprise" | "model". Default "model". */
  source?: string;
  /** Event type. Default "reaction" when actorId is set, else "derived". */
  type?: WorldEventType;
  /** Default: state.meta.round. */
  round?: number;
  /** Default 0. */
  wave?: number;
  /** Acting actor: substitutes "$self" and is recorded as event.actorId. */
  actorId?: string;
  /** Agent scope (allowed path patterns). Omitted = whitelist only. */
  scope?: readonly string[];
  title?: string;
  description?: string;
  evidence?: Evidence[];
  visibility?: "public" | "private";
  /** Injected clock for timestamps; default derives them from the round. */
  clock?: Clock;
  /** Override the generated event id. */
  eventId?: string;
  /**
   * The player's move being applied (state model applyMove): default type "move", the id is
   * recorded on the event, default event id `ev-r{round}-move-{moveId}`.
   */
  moveId?: string;
  /** Called once after the effects are applied (e.g. recomputeDerived). */
  recompute?: RecomputeFn;
  /** Append a "consistency" event for rejections and clamps. Default true. */
  logConsistency?: boolean;
}

export interface RejectedEffect {
  effect: Effect;
  reason: string;
}

export interface AdjustedEffect {
  /** As proposed. */
  effect: Effect;
  /** As effectively applied. */
  applied: Effect;
  reason: string;
}

export interface ApplyResult {
  state: WorldState;
  /** Effects as effectively applied (clamped values rewritten, tokens resolved). */
  applied: Effect[];
  rejected: RejectedEffect[];
  adjusted: AdjustedEffect[];
  /** The WorldEvent appended for the applied effects (none if nothing applied). */
  event?: WorldEvent;
}

type PrevValue = number | string | string[] | null;

interface WriteOk {
  ok: true;
  applied: Effect;
  previous: PrevValue;
  /** Did the state actually change? */
  changed: boolean;
  inverse?: Effect;
  clampNote?: string;
}
type WriteResult = WriteOk | { ok: false; reason: string };

const POSTURES = ActorPostureSchema.options as readonly string[];

/** Who is writing: the acting actor, the source string, an optional declared actor type, the move. */
export interface Writer {
  actorId?: string;
  /** agentId | "player" | "surprise" | "model". Omitted = "player" for proposals; applyEffects defaults to "model". */
  source?: string;
  actorType?: ActorType | "white";
  moveId?: string;
}

/**
 * Authority of a writer (path rule `owner`):
 *   "player"   the leadership's own move: no actor, source "player" (or "model" applying a move)
 *   "company"  the company's state model / internal departments (internal actor or source)
 *   "external" everyone else: any non-internal actor or actor type, surprises, unknown sources
 * Decided by actorId, actorType AND source, so e.g. source "comp-a" without an actorId is external.
 */
export function writerAuthority(state: WorldState, w: Writer): "player" | "company" | "external" {
  const isInternal = (id: string) => hasOwnKey(state.actors, id) && state.actors[id].type === "internal";
  if (w.actorType !== undefined && w.actorType !== "internal") return "external";
  if (w.actorId !== undefined && w.actorId !== "player") return isInternal(w.actorId) ? "company" : "external";
  const src = w.source;
  if (src === undefined || src === "player") return w.actorType === "internal" ? "company" : "player";
  if (src === "model") return w.moveId ? "player" : "company";
  return isInternal(src) ? "company" : "external";
}

/** May this writer write a path with the given owner rule? */
export function mayWrite(state: WorldState, owner: PathRule["owner"], w: Writer): boolean {
  if (!owner) return true;
  const a = writerAuthority(state, w);
  return owner === "player" ? a === "player" : a !== "external";
}

/** "private" if any effect touches a path the public can't observe (U3), else undefined (= public). */
export function defaultEventVisibility(state: WorldState, effects: readonly Effect[]): "private" | undefined {
  return effects.some((e) => !isPathVisible("public", "", e.path, state)) ? "private" : undefined;
}

function boundsFor(path: string): PathRule["bounds"] {
  return matchRule(path)?.bounds;
}

function applyBounds(v: number, bounds: PathRule["bounds"]): number {
  if (bounds?.min !== undefined && v < bounds.min) return bounds.min;
  if (bounds?.max !== undefined && v > bounds.max) return bounds.max;
  return v;
}

/** Deterministic event id: unique within a state's (append-only) eventLog. */
export function nextEventId(state: WorldState, round: number, wave: number, offset = 0): string {
  return `ev-r${round}-w${wave}-${state.eventLog.length + offset}`;
}

function clampNumber(
  path: string,
  oldV: number,
  proposed: number,
  rules: readonly ClampRule[],
  bounds: PathRule["bounds"],
): { value: number; notes: string[] } {
  let v = proposed;
  const notes: string[] = [];
  for (const r of rules) {
    if (!matchPattern(r.path, path)) continue;
    const limits: number[] = [];
    if (r.maxAbsDeltaPerRound !== undefined) limits.push(r.maxAbsDeltaPerRound);
    if (r.maxRelDeltaPerRound !== undefined && oldV !== 0) limits.push(r.maxRelDeltaPerRound * Math.abs(oldV));
    if (limits.length) {
      const lim = Math.min(...limits);
      const d = v - oldV;
      if (Math.abs(d) > lim) {
        v = oldV + Math.sign(d) * lim;
        notes.push(`change limited to ±${round6(lim)} (rule ${r.path})`);
      }
    }
    if (r.min !== undefined && v < r.min) {
      v = r.min;
      notes.push(`min ${r.min} (rule ${r.path})`);
    }
    if (r.max !== undefined && v > r.max) {
      v = r.max;
      notes.push(`max ${r.max} (rule ${r.path})`);
    }
  }
  if (bounds?.min !== undefined && v < bounds.min) {
    v = bounds.min;
    notes.push(`bound min ${bounds.min}`);
  }
  if (bounds?.max !== undefined && v > bounds.max) {
    v = bounds.max;
    notes.push(`bound max ${bounds.max}`);
  }
  return { value: v, notes };
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** Validates and writes ONE effect into `draft` (already cloned). */
function writeEffect(
  draft: WorldState,
  effect: Effect,
  path: string,
  rule: PathRule,
  ctx: GameContext,
): WriteResult {
  const clamps: readonly ClampRule[] = ctx.industry.clamps ?? [];
  const segs = splitPath(path);
  if (segs[0] === "actors" && !hasOwnKey(draft.actors, segs[1])) return { ok: false, reason: `unknown actor "${segs[1]}"` };
  if (!rule.ops.includes(effect.op)) return { ok: false, reason: `op "${effect.op}" not allowed on ${rule.kind} path "${path}"` };
  if (!hasParent(draft, path)) return { ok: false, reason: `unknown path "${path}"` };
  const cur = getAtPath(draft, path);
  const missing = cur === undefined;
  if (missing && !rule.createIfMissing) return { ok: false, reason: `unknown path "${path}"` };
  const applied: Effect = { ...effect, path };

  switch (rule.kind) {
    case "number": {
      if (typeof effect.value !== "number" || !Number.isFinite(effect.value)) {
        return { ok: false, reason: `value for "${path}" must be a finite number` };
      }
      if (!missing && typeof cur !== "number") return { ok: false, reason: `"${path}" does not hold a number` };
      if (missing && effect.op === "mul") return { ok: false, reason: `cannot multiply missing value "${path}"` };
      const oldV = missing ? 0 : (cur as number);
      const proposed = effect.op === "add" ? oldV + effect.value : effect.op === "mul" ? oldV * effect.value : effect.value;
      const { value: v, notes } = clampNumber(path, oldV, proposed, clamps, rule.bounds);
      if (notes.length) {
        applied.value = effect.op === "add" ? v - oldV : effect.op === "mul" ? (oldV !== 0 ? v / oldV : v) : v;
        if (effect.op === "mul" && oldV === 0) applied.op = "set";
        applied.reason = `${effect.reason} [clamped: ${notes.join("; ")}]`;
      }
      setAtPath(draft, path, v);
      const inverse: Effect =
        applied.op === "mul" && v !== 0
          ? { path, op: "mul", value: oldV / v, reason: `Expired: ${effect.reason}` }
          : { path, op: "add", value: oldV - v, reason: `Expired: ${effect.reason}` };
      return { ok: true, applied, previous: missing ? null : oldV, changed: v !== oldV, inverse, clampNote: notes.join("; ") || undefined };
    }
    case "list": {
      if (typeof effect.value !== "string") return { ok: false, reason: `value for list "${path}" must be a string` };
      if (rule.values && !rule.values.includes(effect.value)) return { ok: false, reason: `"${effect.value}" is not allowed in "${path}" (${rule.values.join("|")})` };
      if (!missing && !Array.isArray(cur)) return { ok: false, reason: `"${path}" does not hold a list` };
      const list = missing ? [] : [...(cur as string[])];
      const has = list.includes(effect.value);
      let changed = false;
      if (effect.op === "push" && !has) {
        list.push(effect.value);
        changed = true;
      } else if (effect.op === "remove" && has) {
        list.splice(list.indexOf(effect.value), 1);
        changed = true;
      }
      if (changed || !missing) setAtPath(draft, path, list);
      const inverse: Effect = {
        path,
        op: effect.op === "push" ? "remove" : "push",
        value: effect.value,
        reason: `Expired: ${effect.reason}`,
      };
      return { ok: true, applied, previous: missing ? null : [...(cur as string[])], changed, inverse };
    }
    case "posture":
    case "string": {
      if (typeof effect.value !== "string") return { ok: false, reason: `value for "${path}" must be a string` };
      if (rule.values && !rule.values.includes(effect.value)) return { ok: false, reason: `"${effect.value}" is not allowed for "${path}"` };
      if (rule.valuesFrom === "entryModes" && !ctx.industry.entryModes.some((m) => m.id === effect.value)) {
        return { ok: false, reason: `"${effect.value}" is not an entry mode of the industry pack` };
      }
      if (rule.maxLength !== undefined && effect.value.length > rule.maxLength) return { ok: false, reason: `value for "${path}" is longer than ${rule.maxLength}` };
      if (rule.kind === "posture" && !POSTURES.includes(effect.value)) {
        return { ok: false, reason: `"${effect.value}" is not a posture (${POSTURES.join("|")})` };
      }
      const prev = missing ? null : (cur as string);
      setAtPath(draft, path, effect.value);
      const inverse: Effect | undefined =
        prev === null ? undefined : { path, op: "set", value: prev, reason: `Expired: ${effect.reason}` };
      return { ok: true, applied, previous: prev, changed: prev !== effect.value, inverse };
    }
  }
}

/**
 * Interface contract: applies effects deterministically to a CLONE of `state`.
 * Rejected effects are skipped (and logged), numeric effects are clamped by the
 * industry pack `clamps` (per single effect) and hard bounds.
 */
export function applyEffects(state: WorldState, effects: readonly Effect[], ctx: GameContext, opts: ApplyOptions = {}): ApplyResult {
  const draft = structuredClone(state);
  const round = opts.round ?? state.meta.round;
  const wave = opts.wave ?? 0;
  const source = opts.source ?? "model";
  const vars: PathVars = { self: opts.actorId, companyId: state.meta.companyId };
  const writer: Writer = { actorId: opts.actorId, source, moveId: opts.moveId };
  const eventId = opts.eventId ?? (opts.moveId ? `ev-r${round}-move-${opts.moveId}` : nextEventId(state, round, wave));

  const applied: Effect[] = [];
  const rejected: RejectedEffect[] = [];
  const adjusted: AdjustedEffect[] = [];
  const temps: TemporaryEffect[] = [];

  effects.forEach((effect) => {
    const pc = checkPath(effect.path, opts.scope, vars);
    if (!pc.ok) {
      rejected.push({ effect, reason: pc.reason });
      return;
    }
    if (!mayWrite(state, pc.rule.owner, writer)) {
      rejected.push({ effect, reason: `"${pc.path}" is a ${pc.rule.owner} decision; ${opts.actorId ?? source} can't change it` });
      return;
    }
    const w = writeEffect(draft, effect, pc.path, pc.rule, ctx);
    if (!w.ok) {
      rejected.push({ effect, reason: w.reason });
      return;
    }
    const a: Effect = { ...w.applied, source: w.applied.source ?? source };
    applied.push(a);
    if (w.clampNote) adjusted.push({ effect, applied: a, reason: w.clampNote });
    if (effect.durationRounds && w.changed) {
      temps.push({
        id: `tmp-${eventId}-${applied.length - 1}`,
        effect: a,
        appliedRound: round,
        expiresRound: round + effect.durationRounds,
        sourceEventId: eventId,
        ...(w.inverse ? { inverse: w.inverse } : {}),
        previousValue: w.previous,
      });
    }
  });

  let event: WorldEvent | undefined;
  const timestamp = eventTimestamp(state.meta, round, opts.clock);
  if (applied.length > 0) {
    const visibility = opts.visibility ?? defaultEventVisibility(state, applied);
    event = {
      id: eventId,
      round,
      wave,
      source,
      type: opts.type ?? (opts.moveId ? "move" : opts.actorId ? "reaction" : "derived"),
      title: opts.title ?? (opts.moveId ? `Move ${opts.moveId}` : `${applied.length} effect(s) from ${opts.actorId ?? source}`),
      description: opts.description ?? describeEffects(applied),
      effects: structuredClone(applied),
      evidence: opts.evidence ?? [],
      timestamp,
      ...(opts.actorId ? { actorId: opts.actorId } : {}),
      ...(opts.moveId ? { moveId: opts.moveId } : {}),
      ...(visibility ? { visibility } : {}),
    };
    draft.eventLog.push(structuredClone(event));
  }
  draft.temporaryEffects.push(...structuredClone(temps));

  if ((opts.logConsistency ?? true) && (rejected.length > 0 || adjusted.length > 0)) {
    const lines = [
      ...rejected.map((r) => `REJECTED ${describeEffect(r.effect)}: ${r.reason}`),
      ...adjusted.map((a) => `ADJUSTED ${describeEffect(a.effect)} → ${describeEffect(a.applied)}: ${a.reason}`),
    ];
    draft.eventLog.push({
      id: `${eventId}-c`,
      round,
      wave,
      source: "model",
      type: "consistency",
      title: `Consistency: ${rejected.length} rejected, ${adjusted.length} adjusted (from ${opts.actorId ?? source})`,
      description: lines.join("\n"),
      effects: [],
      evidence: [],
      timestamp,
      ...(opts.actorId ? { actorId: opts.actorId } : {}),
      visibility: "private",
    });
  }

  const out = opts.recompute ? opts.recompute(draft, ctx) : draft;
  // Returned objects share no references with the new state.
  return {
    state: out,
    applied: structuredClone(applied),
    rejected: structuredClone(rejected),
    adjusted: structuredClone(adjusted),
    ...(event ? { event } : {}),
  };
}

export interface ExpireOptions {
  clock?: Clock;
}

/**
 * Interface contract: reverts every temporary effect whose `expiresRound` ≤ meta.round
 * (numbers: inverse delta, so later permanent changes survive; lists: undo the push/remove;
 * strings/postures: restore the previous value only if nobody changed it since).
 * Appends one "derived" event. Never mutates its input.
 */
export function expireTemporaryEffects(state: WorldState, opts: ExpireOptions = {}): WorldState {
  const draft = structuredClone(state);
  const round = draft.meta.round;
  const due = draft.temporaryEffects.filter((t) => t.expiresRound <= round);
  if (due.length === 0) return draft;
  draft.temporaryEffects = draft.temporaryEffects.filter((t) => t.expiresRound > round);

  const reverted: Effect[] = [];
  for (const t of due) {
    const inv = t.inverse;
    if (!inv) continue;
    const cur = getAtPath(draft, inv.path);
    // Reverts re-apply the whitelist hard bounds so values never leave the schema range.
    if (inv.op === "add" && typeof cur === "number" && typeof inv.value === "number") {
      setAtPath(draft, inv.path, applyBounds(cur + inv.value, boundsFor(inv.path)));
    } else if (inv.op === "mul" && typeof cur === "number" && typeof inv.value === "number") {
      setAtPath(draft, inv.path, applyBounds(cur * inv.value, boundsFor(inv.path)));
    } else if ((inv.op === "push" || inv.op === "remove") && Array.isArray(cur) && typeof inv.value === "string") {
      const list = cur as string[];
      const v = inv.value;
      setAtPath(draft, inv.path, inv.op === "remove" ? list.filter((x) => x !== v) : list.includes(v) ? list : [...list, v]);
    } else if (inv.op === "set") {
      if (cur !== t.effect.value) continue; // changed again since: keep the newer value
      setAtPath(draft, inv.path, inv.value);
    } else {
      continue;
    }
    reverted.push(inv);
  }

  if (reverted.length > 0) {
    // Visibility over EVERY due effect (a skipped hidden revert still makes the event private);
    // the description is built only from the reverted effects, which visibleEvent redacts per viewer.
    const visibility = defaultEventVisibility(draft, [...due.map((t) => t.effect), ...reverted]);
    draft.eventLog.push({
      id: nextEventId(draft, round, 0),
      round,
      wave: 0,
      source: "model",
      type: "derived",
      title: `${reverted.length} temporary effect(s) expired`,
      description: describeEffects(reverted),
      effects: reverted,
      evidence: [],
      timestamp: eventTimestamp(draft.meta, round, opts.clock),
      ...(visibility ? { visibility } : {}),
    });
  }
  return draft;
}
