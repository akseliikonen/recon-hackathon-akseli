// runAgent: live → validate → one repair (inside the LLM client) → seeded mock fallback. (PROMPT §6, §7)
import { DEFAULTS } from "../config";
import { createRng, type Rng } from "../rng";
import { formatZodError } from "../llm/types";
import type { LlmClient } from "../llm/types";
import type { AgentTraceStep, Clock, WorldState } from "../types";
import type { AgentContext, AgentDef, AgentMode, AgentRunResult } from "./types";

export interface RunAgentOptions {
  /** Per-agent deadline incl. the repair request (default DEFAULTS.llmTimeoutMs = 25 s). */
  timeoutMs?: number;
  /** Distinguishes several runs of the same agent in one wave (trace id suffix). */
  runIndex?: number;
}

/**
 * Deterministic default clock: startedAt is derived from round and wave (no wall clock).
 * Pass `ctx.clock` (e.g. createStepClock) for finer, still deterministic, ordering.
 */
function defaultStartedAt(state: WorldState, wave: number): number {
  return state.meta.round * 1_000_000 + wave * 10_000;
}

/** A deterministic clock that advances by `stepMs` on every `now()` call. */
export function createStepClock(startMs = 0, stepMs = 1, isoBase = "1970-01-01T00:00:00.000Z"): Clock {
  let t = startMs;
  const base = Date.parse(isoBase);
  return {
    now() {
      const v = t;
      t += stepMs;
      return v;
    },
    iso() {
      return new Date(base + t).toISOString();
    },
  };
}

/** Seeded stream for one agent run: (seed, node, round, "agent", agentId, wave). Independent of the move. */
export function agentRng(state: WorldState, agentId: string, wave = 0, nodeId = "node"): Rng {
  return createRng(state.meta.seed, nodeId, state.meta.round, "agent", agentId, wave);
}

function modeFor(llm: LlmClient, error: string | undefined): AgentMode {
  if (error === undefined) return "live";
  if (error === "mock" && llm.mode === "mock") return "mock";
  return "fallback";
}

export async function runAgent<I, O>(
  def: AgentDef<I, O>,
  ctx: AgentContext<I>,
  llm: LlmClient,
  rng: Rng,
  opts: RunAgentOptions = {},
): Promise<AgentRunResult<O>> {
  const wave = ctx.wave ?? 0;
  const startedAt = ctx.clock ? ctx.clock.now() : defaultStartedAt(ctx.state, wave);
  const warnings: string[] = [];

  let mockCache: { v: O } | undefined;
  const mockOutput = (): O => {
    if (!mockCache) {
      const raw = def.mock(ctx, rng.fork("mock"));
      const parsed = def.outputSchema.safeParse(raw);
      if (!parsed.success) throw new Error(`mock of ${def.id} violates its output schema: ${formatZodError(parsed.error)}`);
      mockCache = { v: parsed.data };
    }
    return structuredClone(mockCache.v);
  };

  let error: string | undefined;
  let output: O | undefined;
  try {
    const prompt = def.buildPrompt(ctx);
    const res = await llm.completeJson({
      agentId: def.id,
      tier: def.tier,
      system: prompt.system,
      user: prompt.user,
      schema: def.outputSchema,
      timeoutMs: opts.timeoutMs ?? DEFAULTS.llmTimeoutMs,
    });
    if (res.ok) output = res.value;
    else error = res.error;
  } catch (e) {
    error = `agent_error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
  }

  const mode = modeFor(llm, error);
  if (mode === "fallback") warnings.push(`${def.id}: LLM output unusable (${error}); using the seeded mock`);
  const source: "live" | "mock" = output !== undefined ? "live" : "mock";
  let final = output !== undefined ? output : mockOutput();

  if (def.finalize) {
    const f = def.finalize(final, ctx, { source, fallback: mockOutput });
    final = f.output;
    warnings.push(...f.warnings);
  }

  const summary = def.describe(final, ctx);
  const end = ctx.clock ? ctx.clock.now() : startedAt;
  const trace: AgentTraceStep = {
    id: `trace-r${ctx.state.meta.round}-w${wave}-${def.id}${opts.runIndex !== undefined ? `-${opts.runIndex}` : ""}`,
    agentId: def.id,
    role: def.role,
    group: def.group,
    wave,
    phase: def.phase,
    startedAt,
    durationMs: Math.max(0, end - startedAt),
    summary: summary.summary,
    effectsCount: summary.effectsCount,
    mode,
    ...(summary.actorIds?.length ? { actorIds: summary.actorIds } : {}),
    ...(summary.reactsTo?.length ? { reactsTo: summary.reactsTo } : {}),
    ...(warnings.length ? { warnings: [...warnings] } : {}),
  };
  return { output: final, trace, warnings, mode, source: mode === "live" ? "llm" : mode };
}
