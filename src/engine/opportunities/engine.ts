// Opportunity Engine, mechanism 1: deterministic trigger rules from the industry pack. (PROMPT §8)
//
// detectOpportunities(prev, next, ctx) evaluates every pack TriggerRule on (next, prev) and
// returns NEW opportunities/threats (wildcard rules fire once per matched key, deduped against
// open ones, `once` and `cooldownRounds` honoured via the eventLog). updateOpportunities also
// expires old ones, resolves level-triggered threats whose condition cleared, and logs events.
// Mechanism 2 (Analyst-generated opportunities) lives with the agents.
import type { Clock, GameContext, LeverAction, Move, Opportunity, TriggerRule, WorldEvent, WorldState } from "../types";
import { eventTimestamp } from "../world/calendar";
import { conditionPaths, isLevelCondition, matchCondition, type ConditionBinding } from "../world/conditions";
import { nextEventId } from "../world/effects";
import { matchPattern } from "../world/paths";

const NO_KEY = "";

/** Deterministic opportunity id: one per (rule, wildcard key, round). */
export function opportunityId(ruleId: string, key: string, round: number): string {
  return `opp:${ruleId}${key ? `@${key}` : ""}:r${round}`;
}

/** Parses an id made by opportunityId (null for analyst ids etc.). */
export function parseOpportunityId(id: string): { ruleId: string; key: string; round: number } | null {
  const m = /^opp:(.+?)(?:@(.+))?:r(\d+)$/.exec(id);
  return m ? { ruleId: m[1], key: m[2] ?? NO_KEY, round: Number(m[3]) } : null;
}

const OPP_EVENT_PREFIX = "ev-";

/** Rounds in which each rule/key fired, from the append-only eventLog. */
function fireHistory(state: WorldState): Map<string, number[]> {
  const h = new Map<string, number[]>();
  for (const e of state.eventLog) {
    if (e.type !== "opportunity" || !e.id.startsWith(OPP_EVENT_PREFIX)) continue;
    const p = parseOpportunityId(e.id.slice(OPP_EVENT_PREFIX.length));
    if (!p) continue;
    const k = `${p.ruleId}@${p.key}`;
    h.set(k, [...(h.get(k) ?? []), p.round]);
  }
  return h;
}

function isOpen(o: Opportunity, round: number): boolean {
  return o.expiresRound === undefined || o.expiresRound > round;
}

function fmtValue(v: unknown): string {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (Array.isArray(v)) return v.join(", ");
  return v === undefined || v === null ? "" : String(v);
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? vars[name] : all));
}

function fillAction(a: LeverAction, vars: Record<string, string>): LeverAction {
  const params: LeverAction["params"] = {};
  for (const [k, v] of Object.entries(a.params)) {
    params[k] = typeof v === "string" ? fill(v, vars) : Array.isArray(v) ? v.map((x) => fill(x, vars)) : v;
  }
  return { ...a, params, ...(a.condition ? { condition: fill(a.condition, vars) } : {}) };
}

/** Events new in `next` that plausibly triggered the rule (touch its paths / come from the key actor). */
function triggeringEvents(prev: WorldState | undefined, next: WorldState, rule: TriggerRule, key: string, bindings: ConditionBinding[]): string[] {
  const old = new Set(prev?.eventLog.map((e) => e.id) ?? []);
  const fresh = next.eventLog.filter((e) => !old.has(e.id) && e.type !== "consistency" && e.type !== "opportunity");
  if (fresh.length === 0) return [];
  const paths = new Set(bindings.map((b) => b.path));
  const patterns = conditionPaths(rule.when, { companyId: next.meta.companyId });
  const hit = fresh.filter(
    (e) => (key !== NO_KEY && e.actorId === key) || e.effects.some((x) => paths.has(x.path) || patterns.some((p) => matchPattern(p, x.path))),
  );
  return (hit.length ? hit : fresh.slice(-3)).map((e) => e.id);
}

export interface DetectOptions {
  /** Default: ctx.industry.triggerRules. */
  rules?: readonly TriggerRule[];
}

/** Interface contract: new opportunities/threats created by the pack trigger rules. Pure. */
export function detectOpportunities(prev: WorldState | undefined, next: WorldState, ctx: GameContext, opts: DetectOptions = {}): Opportunity[] {
  const round = next.meta.round;
  const rules = opts.rules ?? ctx.industry.triggerRules;
  const history = fireHistory(next);
  const out: Opportunity[] = [];

  for (const rule of rules) {
    const m = matchCondition(rule.when, next, prev);
    if (!m.ok) continue;
    // One opportunity per distinct wildcard key (rules without "*" have a single, empty key).
    const byKey = new Map<string, ConditionBinding[]>();
    for (const b of m.bindings) byKey.set(b.key ?? NO_KEY, [...(byKey.get(b.key ?? NO_KEY) ?? []), b]);
    if (byKey.size === 0) byKey.set(NO_KEY, []);
    if (byKey.size > 1) byKey.delete(NO_KEY);

    for (const [key, bindings] of byKey) {
      if (next.opportunities.some((o) => o.ruleId === rule.id && isOpen(o, round) && (parseOpportunityId(o.id)?.key ?? NO_KEY) === key)) continue;
      const fired = history.get(`${rule.id}@${key}`) ?? [];
      if (rule.once && fired.length > 0) continue;
      if (rule.cooldownRounds !== undefined && fired.some((r) => round - r <= rule.cooldownRounds! && r !== round)) continue;
      if (fired.includes(round)) continue;

      const id = opportunityId(rule.id, key, round);
      const t = rule.create;
      const seasonId = next.environment.season;
      const vars: Record<string, string> = {
        key,
        actorName: next.actors[key]?.name ?? key,
        value: fmtValue(bindings[0]?.value),
        season: ctx.industry.seasonCalendar.find((s) => s.seasonId === seasonId)?.label ?? seasonId,
      };
      const prefillMove: Move | undefined = t.prefill
        ? {
            id: `move-${id}`,
            title: fill(t.prefill.title, vars),
            posture: t.prefill.posture,
            actions: t.prefill.actions.map((a) => fillAction(a, vars)),
            rationale: fill(t.description, vars),
            source: "opportunity",
            opportunityId: id,
          }
        : undefined;
      out.push({
        id,
        kind: t.kind,
        title: fill(t.title, vars),
        description: fill(t.description, vars),
        triggeredBy: triggeringEvents(prev, next, rule, key, bindings),
        suggestedLevers: [...t.suggestedLevers],
        ...(t.expiresInRounds !== undefined ? { expiresRound: round + t.expiresInRounds } : {}),
        urgency: t.urgency,
        createdRound: round,
        source: "rule",
        ruleId: rule.id,
        ...(rule.description ? { justification: rule.description } : {}),
        ...(t.forcesDecision ? { forcesDecision: true } : {}),
        ...(prefillMove ? { prefillMove } : {}),
      });
    }
  }
  return out;
}

export interface ExpireResult {
  state: WorldState;
  /** Past their expiresRound. */
  expired: Opportunity[];
  /** Level-triggered rule threats/opportunities (no expiry) whose condition no longer holds. */
  resolved: Opportunity[];
}

/** Removes expired opportunities and resolves stale level-triggered ones. Never mutates `state`. */
export function expireOpportunities(state: WorldState, ctx: GameContext): ExpireResult {
  const draft = structuredClone(state);
  const round = draft.meta.round;
  const rules = new Map(ctx.industry.triggerRules.map((r) => [r.id, r]));
  const expired: Opportunity[] = [];
  const resolved: Opportunity[] = [];
  draft.opportunities = draft.opportunities.filter((o) => {
    if (!isOpen(o, round)) {
      expired.push(o);
      return false;
    }
    const rule = o.source === "rule" && o.ruleId ? rules.get(o.ruleId) : undefined;
    if (rule && o.expiresRound === undefined && isLevelCondition(rule.when)) {
      const key = parseOpportunityId(o.id)?.key ?? NO_KEY;
      const m = matchCondition(rule.when, draft);
      const still = m.ok && (key === NO_KEY || m.bindings.some((b) => b.key === key));
      if (!still) {
        resolved.push(o);
        return false;
      }
    }
    return true;
  });
  return { state: draft, expired, resolved };
}

export interface UpdateOptions extends DetectOptions {
  clock?: Clock;
}

export interface UpdateResult extends ExpireResult {
  created: Opportunity[];
}

/**
 * Full Opportunity Engine step on `next` (prev = the state before this round's changes):
 * expire/resolve → detect → append opportunities + one "opportunity" event each (+ one
 * "derived" event for expired/resolved ones). Never mutates its inputs.
 */
export function updateOpportunities(prev: WorldState | undefined, next: WorldState, ctx: GameContext, opts: UpdateOptions = {}): UpdateResult {
  const ex = expireOpportunities(next, ctx);
  const state = ex.state;
  const created = detectOpportunities(prev, state, ctx, opts);
  const round = state.meta.round;
  const timestamp = eventTimestamp(state.meta, round, opts.clock);

  const gone = [...ex.expired, ...ex.resolved];
  if (gone.length > 0) {
    state.eventLog.push({
      id: nextEventId(state, round, 0),
      round,
      wave: 0,
      source: "model",
      type: "derived",
      title: `${gone.length} opportunity/threat(s) closed`,
      description: [...ex.expired.map((o) => `expired: ${o.title}`), ...ex.resolved.map((o) => `resolved: ${o.title}`)].join("; "),
      effects: [],
      evidence: [],
      timestamp,
      visibility: "private",
    });
  }
  for (const o of created) {
    state.opportunities.push(o);
    const ev: WorldEvent = {
      id: `${OPP_EVENT_PREFIX}${o.id}`,
      round,
      wave: 0,
      source: "model",
      type: "opportunity",
      title: o.title,
      description: o.description,
      effects: [],
      evidence: o.ruleId ? [{ kind: "data", ref: o.ruleId, confidence: "estimate", note: "industry pack trigger rule" }] : [],
      timestamp,
      visibility: "private",
    };
    state.eventLog.push(ev);
  }
  return { state, created, expired: ex.expired, resolved: ex.resolved };
}
