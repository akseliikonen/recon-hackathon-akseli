import { describe, expect, it } from "vitest";
import { DEFAULTS, MODEL_DEFAULTS, readEnv } from "../src/engine/config";

describe("config", () => {
  it("defaults to mock mode with default models", () => {
    const r = readEnv({});
    expect(r.llmMode).toBe("mock");
    expect(r.models).toEqual(MODEL_DEFAULTS);
    expect(r.warnings).toEqual([]);
  });

  it("live only when OPENROUTER_API_KEY is set", () => {
    const noKey = readEnv({ LLM_MODE: "live" });
    expect(noKey.llmMode).toBe("mock");
    expect(noKey.warnings[0]).toContain("OPENROUTER_API_KEY");
    expect(readEnv({ LLM_MODE: "LIVE", OPENROUTER_API_KEY: "k" }).llmMode).toBe("live");
    expect(readEnv({ LLM_MODE: "mock", OPENROUTER_API_KEY: "k" }).llmMode).toBe("mock");
    expect(readEnv({ LLM_MODE: "live", OPENROUTER_API_KEY: "  " }).llmMode).toBe("mock");
  });

  it("model overrides from env", () => {
    expect(readEnv({ MODEL_FAST: "a/b", MODEL_SMART: "" }).models).toEqual({ fast: "a/b", smart: MODEL_DEFAULTS.smart });
  });

  it("selection weights sum to 1 and worlds stay within bounds", () => {
    const w = Object.values(DEFAULTS.selectionWeights).reduce((s, x) => s + x, 0);
    expect(w).toBeCloseTo(1, 10);
    expect(DEFAULTS.worlds).toBeGreaterThanOrEqual(DEFAULTS.minWorlds);
    expect(DEFAULTS.worlds).toBeLessThanOrEqual(DEFAULTS.maxWorlds);
  });
});
