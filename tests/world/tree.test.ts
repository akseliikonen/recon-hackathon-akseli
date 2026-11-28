import { describe, expect, it } from "vitest";
import { GameTreeSchema } from "../../src/engine/schemas";
import type { FutureWorld, WorldState } from "../../src/engine/types";
import { addChild, childrenOf, createRoot, diffStates, findChild, getNode, leaves, pathTo, setCurrent } from "../../src/engine/world/tree";
import { testFutureWorld, testMove, testWorldState } from "../fixtures";

function nextState(mut: (s: WorldState) => void): WorldState {
  const s = testWorldState();
  s.meta.round = 1;
  s.meta.quarterLabel = "Q2 2027";
  mut(s);
  return s;
}

const worlds = (): FutureWorld[] => [
  { ...testFutureWorld(), id: "w-a", simShare: 0.5, estimatedLikelihood: 0.4 },
  { ...testFutureWorld(), id: "w-b", kind: "critical_risk", simShare: 0.2, estimatedLikelihood: 0.25, isCriticalRisk: true },
];

describe("tree", () => {
  it("createRoot builds a valid one-node tree", () => {
    const t = createRoot(testWorldState());
    expect(t.rootId).toBe("n0");
    expect(t.currentId).toBe("n0");
    expect(t.gameId).toBe("game-test");
    expect(getNode(t, "n0")).toMatchObject({ parentId: null, round: 0, kind: "root", pathPlausibility: 1, childIds: [] });
    expect(GameTreeSchema.safeParse(t).success).toBe(true);
  });

  it("branching keeps the parent (and the input tree) unchanged, except the parent's childIds", () => {
    const t0 = createRoot(testWorldState());
    const snapshot = structuredClone(t0);
    const childState = nextState((s) => {
      s.company.kpis.cash = 12_000_000;
      s.actors["comp-a"].posture = "aggressive";
    });
    const { tree: t1, node: a } = addChild(t0, "n0", { state: childState, moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-a" });
    expect(t0).toEqual(snapshot); // input tree untouched
    expect(getNode(t1, "n0").state).toEqual(snapshot.nodes.n0.state);
    expect(getNode(t1, "n0").childIds).toEqual([a.id]);

    // The stored child is a copy: later mutation of the caller's object doesn't leak in.
    childState.company.kpis.cash = -1;
    expect(getNode(t1, a.id).state.company.kpis.cash).toBe(12_000_000);

    const { tree: t2, node: b } = addChild(t1, "n0", { state: nextState(() => {}), moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-b" });
    expect(getNode(t1, "n0").childIds).toEqual([a.id]); // t1 untouched by the second branch
    expect(getNode(t2, "n0").childIds).toEqual([a.id, b.id]);
    expect(getNode(t2, a.id)).toEqual(getNode(t1, a.id));
    expect(GameTreeSchema.safeParse(t2).success).toBe(true);
  });

  it("child nodes record the branch and multiply path plausibility", () => {
    const t0 = createRoot(testWorldState());
    const { tree: t1, node: a } = addChild(t0, "n0", { state: nextState(() => {}), moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-a" });
    expect(a).toMatchObject({ kind: "outcome", parentId: "n0", round: 1, chosenWorldId: "w-a", pathPlausibility: 0.5, pathEstimatedLikelihood: 0.4 });
    expect(a.moveTaken?.id).toBe("move-pilot");
    const { node: c } = addChild(t1, a.id, { state: nextState((s) => (s.meta.round = 2)), moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-b" });
    expect(c.pathPlausibility).toBeCloseTo(0.1, 10);
    expect(c.pathEstimatedLikelihood).toBeCloseTo(0.1, 10);
    expect(t1.currentId).toBe(a.id);
  });

  it("pathTo, leaves, childrenOf, findChild, setCurrent", () => {
    let t = createRoot(testWorldState());
    const r1 = addChild(t, "n0", { state: nextState(() => {}), moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-a" });
    t = r1.tree;
    const r2 = addChild(t, r1.node.id, { state: nextState((s) => (s.meta.round = 2)), simShare: 0.3 });
    t = r2.tree;
    const r3 = addChild(t, "n0", { state: nextState(() => {}), moveTaken: testMove(), worlds: worlds(), chosenWorldId: "w-b" });
    t = r3.tree;
    expect(pathTo(t, r2.node.id).map((n) => n.id)).toEqual(["n0", r1.node.id, r2.node.id]);
    expect(leaves(t).map((n) => n.id).sort()).toEqual([r2.node.id, r3.node.id].sort());
    expect(childrenOf(t, "n0").map((n) => n.id)).toEqual([r1.node.id, r3.node.id]);
    expect(findChild(t, "n0", "move-pilot", "w-b")?.id).toBe(r3.node.id);
    expect(findChild(t, "n0", "move-pilot", "w-zzz")).toBeUndefined();
    const back = setCurrent(t, "n0");
    expect(back.currentId).toBe("n0");
    expect(t.currentId).toBe(r3.node.id);
    expect(() => setCurrent(t, "nope")).toThrow();
    expect(() => addChild(t, "nope", { state: testWorldState() })).toThrow();
  });

  it("node ids are deterministic", () => {
    const build = () => {
      const t = createRoot(testWorldState());
      return addChild(t, "n0", { state: nextState(() => {}) }).node.id;
    };
    expect(build()).toBe(build());
  });

  it("computes diffFromParent", () => {
    const t0 = createRoot(testWorldState());
    const { node } = addChild(t0, "n0", {
      state: nextState((s) => {
        s.company.kpis.cash = 12_000_000;
        s.actors["comp-a"].posture = "aggressive";
        s.environment.regulatory.flags = ["compliance_review"];
      }),
    });
    const d = node.diffFromParent!;
    expect(d.kpis).toEqual([{ key: "cash", from: 15_000_000, to: 12_000_000, delta: -3_000_000, deltaPct: -20 }]);
    expect(d.changes).toEqual(
      expect.arrayContaining([
        { path: "actors.comp-a.posture", from: "watchful", to: "aggressive" },
        { path: "environment.regulatory.flags", from: [], to: ["compliance_review"] },
      ]),
    );
    expect(d.summary.join(" | ")).toMatch(/cash/);
    expect(d.summary.join(" | ")).toMatch(/Alpha Mart/);
    expect(diffStates(testWorldState(), testWorldState())).toEqual({ kpis: [], changes: [], summary: [] });
  });
});
