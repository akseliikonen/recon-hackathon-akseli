import { describe, expect, it } from "vitest";
import type { ActorAction, WorldEvent, WorldState } from "../../src/engine/types";
import { isEventVisible, isPathVisible, visibilityClassFor, visibleStateFor } from "../../src/engine/world/visibility";
import { testMove, testWorldState } from "../fixtures";

function ev(id: string, extra: Partial<WorldEvent>): WorldEvent {
  return {
    id,
    round: 0,
    wave: 1,
    source: "model",
    type: "reaction",
    title: id,
    description: id,
    effects: [],
    evidence: [],
    timestamp: "2027-01-01T00:00:00.000Z",
    ...extra,
  };
}

function action(id: string, actorId: string, visibility: "public" | "private"): ActorAction {
  return {
    id,
    actorId,
    round: 0,
    wave: 1,
    action: "custom",
    title: id,
    description: id,
    effects: [],
    rationale: "",
    evidence: [],
    confidence: "assumption",
    visibility,
  };
}

function richState(): WorldState {
  const s = testWorldState();
  s.company.kpis.storesOpen = 2;
  s.company.kpis.capexCommitted = 4_500_000;
  s.company.footprint = [{ city: "alpha-city", stores: 2, openedRound: 0 }];
  s.company.pipeline = [{ id: "p1", city: "beta-town", stores: 3, decidedRound: 0, opensRound: 1, capexPerStore: 1_500_000 }];
  s.company.strategy.activeMoves = [testMove()];
  s.company.commitments = [
    { id: "lease-1", kind: "lease", description: "Alpha Mall lease", madeRound: 0, amountPerQ: 100_000, counterpartyId: "landlords", status: "active" },
    { id: "supply-1", kind: "supply", description: "Supplier deal", madeRound: 0, counterpartyId: "supplier-x", status: "active" },
  ];
  s.actors["comp-a"].memo = "Alpha's secret plan";
  s.actors["comp-a"].resources = { cash: 9_000_000, marketingBudgetQ: 400_000 };
  s.actors["comp-a"].lastActions = [action("a-pub", "comp-a", "public"), action("a-priv", "comp-a", "private")];
  s.actors.landlords.relationship = 0.2;
  s.opportunities = [];
  s.eventLog = [
    ev("e-move", {
      type: "move",
      source: "player",
      title: "Pilot",
      effects: [
        { path: "company.operating.marketingQ", op: "set", value: 300_000, reason: "spend" },
        { path: "company.kpis.priceIndex", op: "set", value: 0.95, reason: "price" },
      ],
    }),
    ev("e-rent", {
      source: "channel_partners",
      actorId: "landlords",
      visibility: "private",
      effects: [{ path: "company.operating.costMult", op: "mul", value: 1.03, reason: "rent" }],
    }),
    ev("e-alpha-priv", { source: "competitor", actorId: "comp-a", visibility: "private" }),
    ev("e-cons", { type: "consistency", visibility: "private" }),
  ];
  return s;
}

describe("visibility classes", () => {
  it("uses the actor's data-defined class, else the type default", () => {
    const s = richState();
    expect(visibilityClassFor("competitor", "comp-a", s)).toBe("public");
    expect(visibilityClassFor("partner", "landlords", s)).toBe("counterparty");
    expect(visibilityClassFor("internal", "cfo", s)).toBe("internal");
    expect(visibilityClassFor("regulator", "not-in-state", s)).toBe("regulator");
    expect(visibilityClassFor("white", "director", s)).toBe("full");
  });
});

describe("visibleStateFor: competitor (public)", () => {
  const s = richState();
  const v = visibleStateFor("competitor", "comp-a", s);

  it("hides the company's cash, financials and plans", () => {
    expect(v.company.kpis.cash).toBeUndefined();
    expect(v.company.kpis.capexCommitted).toBeUndefined();
    expect(v.company.kpis.ebitQ).toBeUndefined();
    expect(v.company.kpis.revenueQ).toBeUndefined();
    expect(v.company.pipeline).toBeUndefined();
    expect(v.company.operating).toBeUndefined();
    expect(v.company.strategy.activeMoves).toBeUndefined();
    expect(v.company.commitments).toEqual([]);
    expect(v.company.assumptions).toBeUndefined();
    expect(v.opportunities).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain("15000000");
    expect(JSON.stringify(v)).not.toContain("4500000");
    expect(v.hidden.length).toBeGreaterThan(0);
  });

  it("shows public company facts and the market", () => {
    expect(v.company.kpis.storesOpen).toBe(2);
    expect(v.company.kpis.priceIndex).toBe(1);
    expect(v.company.footprint).toHaveLength(1);
    expect(v.company.strategy.channels).toEqual(["stores"]);
    expect(v.market.priceLevelIndex).toBe(1);
    expect(v.environment.season).toBe("low");
  });

  it("sees its own private state, but not other actors' private state", () => {
    expect(v.self?.memo).toBe("Alpha's secret plan");
    expect(v.self?.resources.cash).toBe(9_000_000);
    expect(v.actors["comp-b"].posture).toBe("watchful");
    expect(v.actors["comp-b"]).not.toHaveProperty("resources");
    expect(v.actors["comp-b"]).not.toHaveProperty("memo");
    expect(v.actors.landlords).not.toHaveProperty("relationship");
    const other = visibleStateFor("competitor", "comp-b", s);
    expect(other.actors["comp-a"].lastActions.map((a) => a.id)).toEqual(["a-pub"]);
    expect(other.actors["comp-a"]).not.toHaveProperty("memo");
  });

  it("filters events: no private deals of others, no internal effect details", () => {
    const ids = v.events.map((e) => e.id);
    expect(ids).toEqual(["e-move", "e-alpha-priv"]);
    const move = v.events[0];
    expect(move.effects.map((e) => e.path)).toEqual(["company.kpis.priceIndex"]);
    const b = visibleStateFor("competitor", "comp-b", s);
    expect(b.events.map((e) => e.id)).toEqual(["e-move"]);
  });

  it("does not leak references into the world state", () => {
    v.market.shares["comp-a"] = 99;
    expect(s.market.shares["comp-a"]).toBe(35);
  });
});

describe("visibleStateFor: other classes", () => {
  const s = richState();

  it("counterparty sees only its own terms with the company", () => {
    const v = visibleStateFor("partner", "landlords", s);
    expect(v.company.commitments?.map((c) => c.id)).toEqual(["lease-1"]);
    expect(v.self?.relationship).toBe(0.2);
    expect(v.company.kpis.cash).toBeUndefined();
    expect(v.events.map((e) => e.id)).toEqual(["e-move", "e-rent"]);
  });

  it("regulator sees filings (staff, pipeline) but not cash", () => {
    const v = visibleStateFor("regulator", "authority", s);
    expect(v.company.kpis.staff).toBe(0);
    expect(v.company.pipeline).toHaveLength(1);
    expect(v.company.kpis.cash).toBeUndefined();
  });

  it("internal departments see the company's internals and the company's private events", () => {
    const v = visibleStateFor("internal", "cfo", s);
    expect(v.company.kpis.cash).toBe(15_000_000);
    expect(v.company.pipeline).toHaveLength(1);
    expect(v.company.strategy.activeMoves).toHaveLength(1);
    expect(v.company.commitments).toHaveLength(2);
    expect(v.opportunities).toEqual([]);
    expect(v.events.map((e) => e.id)).toEqual(["e-move", "e-rent"]);
    expect(v.events[0].effects).toHaveLength(2);
    expect(v.actors["comp-a"]).not.toHaveProperty("memo");
  });

  it("the white cell sees everything", () => {
    const v = visibleStateFor("white", "director", s);
    expect(v.viewer.visibility).toBe("full");
    expect(v.company.kpis.cash).toBe(15_000_000);
    expect(v.events).toHaveLength(4);
    expect(v.actors["comp-a"]).toHaveProperty("memo", "Alpha's secret plan");
  });
});

describe("path and event checks", () => {
  const s = richState();
  it("isPathVisible", () => {
    expect(isPathVisible("public", "comp-a", "company.kpis.cash", s)).toBe(false);
    expect(isPathVisible("public", "comp-a", "company.kpis.priceIndex", s)).toBe(true);
    expect(isPathVisible("public", "comp-a", "actors.comp-a.resources.cash", s)).toBe(true);
    expect(isPathVisible("public", "comp-a", "actors.comp-b.resources.cash", s)).toBe(false);
    expect(isPathVisible("internal", "cfo", "company.kpis.cash", s)).toBe(true);
    expect(isPathVisible("public", "comp-a", "meta.seed", s)).toBe(false);
  });
  it("isEventVisible", () => {
    const rent = s.eventLog[1];
    expect(isEventVisible("public", "comp-a", rent, s)).toBe(false);
    expect(isEventVisible("counterparty", "landlords", rent, s)).toBe(true);
    expect(isEventVisible("internal", "cfo", rent, s)).toBe(true);
  });
});
