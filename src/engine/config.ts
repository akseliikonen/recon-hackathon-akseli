/**
 * Engine tunables, model defaults and env resolution. Company/country/industry
 * specific values never live here — they come from /data packs.
 */
import type { Env, LlmMode, ModelTier } from "./types";

export const DEFAULTS = {
  /** U4 step 2: candidate trajectories sampled per decision. */
  trajectories: 300,
  /** U4 beam search: branches kept per level (likelihood × impact). */
  beamWidth: 5,
  /** U4 beam search depth (levels = waves + surprise roll). */
  beamDepth: 4,
  /** U4 step 4: future worlds selected per decision (configurable within min..max). */
  worlds: 3,
  minWorlds: 3,
  maxWorlds: 5,
  /** PROMPT §7: reaction waves per round. */
  maxWaves: 3,
  /** PROMPT §7: Director activates at most this many actors per wave. */
  maxActorsPerWave: 5,
  /** U4: alternative reactions per activated actor. */
  reactionOptionsMin: 2,
  reactionOptionsMax: 3,
  /** PROMPT §7: parallel agent calls. */
  concurrency: 6,
  /** PROMPT §11: per LLM call; on timeout the agent falls back to its mock. */
  llmTimeoutMs: 25_000,
  /** U11: LLM call budget per decision in live mode. */
  llmBudgetPerDecision: 15,
  /** PROMPT §13: default demo length (10 rounds = 2.5 years). */
  defaultRounds: 10,
  /** Default calendar anchor for round 0 (overridable per game). */
  startYear: 2027,
  startQuarter: 1 as 1 | 2 | 3 | 4,
  /**
   * U4 scenario selection: each candidate cluster gets five scores in 0..1 and
   * total = Σ weight × score (weights sum to 1).
   * - plausibility (0.30): sim share of the cluster, normalised to the largest cluster
   * - impact (0.25): magnitude of KPI change vs the parent state (revenue, EBIT, cash, share)
   * - novelty (0.15): how different its mechanisms/reactions are from the parent's history
   * - diversity (0.15): distance to the worlds already selected (greedy pick)
   * - actionability (0.15): whether leadership has levers to respond (opportunities, tripwires)
   * The Critical Risk slot ignores plausibility below the critical-risk floor (see calibrator).
   */
  selectionWeights: {
    plausibility: 0.3,
    impact: 0.25,
    novelty: 0.15,
    diversity: 0.15,
    actionability: 0.15,
  },
  /**
   * PROMPT §10 calibrator (U4: output is "estimated likelihood (uncalibrated)"):
   * p = normalise(llmWeight × p_llm + priorWeight × p_prior), each world clamped to
   * [minShare, maxShare], the Critical Risk world ≥ criticalRiskFloor, sum = 1.
   */
  calibrator: {
    llmWeight: 0.6,
    priorWeight: 0.4,
    minShare: 0.03,
    maxShare: 0.6,
    criticalRiskFloor: 0.05,
  },
  /** U4 plausibility label from simShare: ≥ high → "high", ≥ medium → "medium", else "low". */
  plausibilityBands: { high: 0.3, medium: 0.1 },
} as const;

/** Default OpenRouter model ids — verify on openrouter.ai/models. Overridden by MODEL_FAST / MODEL_SMART. */
export const MODEL_DEFAULTS: Record<ModelTier, string> = {
  fast: "google/gemini-2.5-flash",
  smart: "anthropic/claude-sonnet-4.5",
};

export interface ResolvedEnv {
  llmMode: LlmMode;
  models: Record<ModelTier, string>;
  openRouterApiKey?: string;
  firecrawlApiKey?: string;
  /** e.g. "LLM_MODE=live requested but OPENROUTER_API_KEY is not set; using mock". */
  warnings: string[];
}

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/**
 * Resolves the runtime env. LLM_MODE defaults to "mock"; "live" only takes effect
 * when OPENROUTER_API_KEY is set.
 */
export function readEnv(env: Env = {}): ResolvedEnv {
  const warnings: string[] = [];
  const key = clean(env.OPENROUTER_API_KEY);
  const requested = clean(env.LLM_MODE)?.toLowerCase();
  let llmMode: LlmMode = "mock";
  if (requested === "live") {
    if (key) llmMode = "live";
    else warnings.push("LLM_MODE=live requested but OPENROUTER_API_KEY is not set; using mock");
  } else if (requested !== undefined && requested !== "mock") {
    warnings.push(`Unknown LLM_MODE "${requested}"; using mock`);
  }
  return {
    llmMode,
    models: {
      fast: clean(env.MODEL_FAST) ?? MODEL_DEFAULTS.fast,
      smart: clean(env.MODEL_SMART) ?? MODEL_DEFAULTS.smart,
    },
    openRouterApiKey: key,
    firecrawlApiKey: clean(env.FIRECRAWL_API_KEY),
    warnings,
  };
}
