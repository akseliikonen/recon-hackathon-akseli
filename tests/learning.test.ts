// PROMPT_UPDATE_2 §25 focused tests for the Strategic Learning layer.
import { describe, expect, it } from "vitest";
import { runLearningDemo } from "../scripts/learn";
import { applyFeedback, coverageOf } from "../src/engine/learning";
import { analyzeForProfile, emptyBelief } from "../src/engine/orchestrator";

describe("strategic learning layer", async () => {
  const demo = await runLearningDemo(42);
  const [a, b] = demo.org.profiles;
  const ra = demo.results[a.id];
  const rb = demo.results[b.id];

  it("same candidate pool, different profiles → different priorities and explanations", () => {
    expect(ra.candidates.map((c) => c.worldId)).toEqual(rb.candidates.map((c) => c.worldId));
    // PROMPT_UPDATE_3 §13/§16: diverse mechanisms first; the team-specific priority must differ.
    expect(ra.selection[0].worldId).not.toBe(rb.selection[0].worldId);
    expect(ra.insights[0].themes).not.toEqual(rb.insights[0].themes);
    expect(ra.selection.map((s) => s.whyThisMatters)).not.toEqual(rb.selection.map((s) => s.whyThisMatters));
  });

  it("profile A's top insight challenges its cross-market assumption", () => {
    const top = ra.insights[0];
    expect(top.themes).toContain("resource_strain");
    expect(top.classification).toBe("assumption_challenge");
    expect(top.challengedAssumptionIds).toContain("A-as-2");
  });

  it("missing documentation does not imply ignorance", () => {
    const c = coverageOf(emptyBelief(), "capital");
    expect(c.coverage).toBe("not_addressed");
    const blind = ra.insights.find((i) => i.classification === "potential_blind_spot");
    if (blind) expect(blind.leadershipContext).toMatch(/does not appear to have been addressed/);
    for (const i of [...ra.insights, ...rb.insights]) expect(i.leadershipContext).not.toMatch(/unaware|does not know/i);
  });

  it("known insights are not repeatedly prioritised after 'already considered'", () => {
    const top = ra.insights[0];
    const belief = applyFeedback(a.belief, top, "already_considered");
    const again = analyzeForProfile(demo.round.candidates, demo.round.reactionTree, demo.node, demo.move, demo.game, belief);
    expect(again.insights[0].id).not.toBe(top.id);
  });

  it("selected futures teach different main lessons (PROMPT_UPDATE_3 §13)", () => {
    for (const r of [ra, rb]) {
      const mains = r.selection.map((s) => s.themes[0]);
      expect(new Set(mains).size).toBe(mains.length);
    }
  });

  it("implausible developments are not selected merely for novelty", () => {
    const lowOnly = ra.candidates.filter((c) => c.plausibility === "low" && c.impact !== "high").map((c) => c.worldId);
    for (const s of ra.selection) expect(lowOnly).not.toContain(s.worldId);
  });

  it("no numeric probabilities in the learning output", () => {
    const text = JSON.stringify(ra);
    expect(text).not.toMatch(/probability|\d+(\.\d+)?\s?%/i);
  });
});
