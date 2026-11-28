import { describe, expect, it } from "vitest";
import type { Assumption, Effect, PipelineEntry, WorldEvent, WorldState } from "../../src/engine/types";
import { logViolations, validateProposal, type Proposal } from "../../src/engine/world/consistency";
import { applyEffects } from "../../src/engine/world/effects";
import { testContext, testWorldState } from "../fixtures";

const ctx = testContext(); // openingLeadTimeQ = 1, capexPerStore 1.5M

const eff = (path: string, op: Effect["op"], value: number | string): Effect => ({ path, op, value, reason: "test" });
const financing = (value?: number): Assumption => ({
  id: "as-fin",
  text: "Extra financing is secured",
  ...(value !== undefined ? { value } : {}),
  confidence: "assumption",
  provenance: "assumption",
  owner: "cfo",
  category: "financing",
});
const pipe = (id: string, stores: number, decidedRound = 0, opensRound = 1): PipelineEntry => ({
  id,
  city: "alpha-city",
  stores,
  decidedRound,
  opensRound,
  capexPerStore: 1_500_000,
});

function state(): WorldState {
  const s = testWorldState();
  s.company.kpis.storesOpen = 2;
  s.company.kpis.storesPipeline = 3;
  s.company.kpis.capexCommitted = 4_500_000; // available = 15M − 4.5M = 10.5M
  s.company.pipeline = [pipe("p-existing", 3)];
  s.company.commitments = [
    { id: "lease-1", kind: "lease", description: "Lease", madeRound: 0, untilRound: 8, amountPerQ: 100_000, counterpartyId: "landlords", status: "active" },
    { id: "capex-dc", kind: "capex", description: "DC fit-out", madeRound: 0, amount: 2_000_000, status: "active" },
  ];
  const evs: WorldEvent[] = [
    { id: "e-move", round: 0, wave: 0, source: "player", type: "move", title: "Pilot", description: "", effects: [], evidence: [], timestamp: "t" },
    {
      id: "e-rent",
      round: 0,
      wave: 1,
      source: "channel_partners",
      actorId: "landlords",
      visibility: "private",
      type: "reaction",
      title: "Rent",
      description: "",
      effects: [{ path: "company.operating.costMult", op: "mul", value: 1.03, reason: "rent" }],
      evidence: [],
      timestamp: "t",
    },
  ];
  s.eventLog = evs;
  return s;
}

const rules = (r: ReturnType<typeof validateProposal>) => r.violations.map((v) => `${v.rule}:${v.severity}`);

describe("U7 rule 1: capital can't be spent twice", () => {
  it("rejects spending beyond available funds (cash − committed capex)", () => {
    const r = validateProposal(
      state(),
      { effects: [], spend: [{ id: "s1", amount: 6_000_000, purpose: "fit-out" }, { id: "s2", amount: 6_000_000, purpose: "marketing" }] },
      ctx,
    );
    expect(r.ok).toBe(false);
    expect(r.adjusted.spend?.map((s) => s.id)).toEqual(["s1"]);
    expect(rules(r)).toEqual(["capital:rejected"]);
    expect(r.funds).toMatchObject({ available: 10_500_000, used: 6_000_000, remaining: 4_500_000 });
  });

  it("rejects the same funds spent twice (duplicate ids, already-committed ids)", () => {
    const r = validateProposal(
      state(),
      {
        effects: [],
        spend: [
          { id: "s1", amount: 1_000_000, purpose: "a" },
          { id: "s1", amount: 1_000_000, purpose: "a again" },
          { id: "capex-dc", amount: 2_000_000, purpose: "DC fit-out (already committed)" },
        ],
      },
      ctx,
    );
    expect(r.adjusted.spend?.map((s) => s.purpose)).toEqual(["a"]);
    expect(r.violations.filter((v) => v.rule === "capital")).toHaveLength(2);
  });

  it("trims a store pipeline to what the cash can fund", () => {
    const r = validateProposal(state(), { effects: [], pipeline: [pipe("p-new", 7)] }, ctx);
    // 7 × 1.5M = 10.5M fits exactly; capacity 12 − 5 = 7 fits exactly
    expect(r.ok).toBe(true);
    const r2 = validateProposal({ ...state(), company: { ...state().company, kpis: { ...state().company.kpis, cash: 9_000_000 } } }, { effects: [], pipeline: [pipe("p-new", 7)] }, ctx);
    expect(r2.adjusted.pipeline?.[0].stores).toBe(3); // (9M − 4.5M) / 1.5M
    expect(rules(r2)).toEqual(["capital:adjusted"]);
  });

  it("a stated financing assumption extends the funds (warning, not rejection)", () => {
    const r = validateProposal(
      state(),
      {
        effects: [],
        spend: [{ id: "s1", amount: 6_000_000, purpose: "a" }, { id: "s2", amount: 6_000_000, purpose: "b" }],
        assumptions: [financing(5_000_000)],
      },
      ctx,
    );
    expect(r.ok).toBe(true);
    expect(r.adjusted.spend).toHaveLength(2);
    expect(rules(r)).toEqual(["capital:warning"]);
  });

  it("acquisition outflows count against the same funds", () => {
    const r = validateProposal(state(), { effects: [eff("company.operating.acquisitionsQ", "add", 30_000_000)] }, ctx);
    expect(r.adjusted.effects).toHaveLength(0);
    expect(rules(r)).toEqual(["capital:rejected"]);
  });
});

describe("U7 rule 2: capacity can't be exceeded without an operational change", () => {
  it("trims new stores to logistics capacity", () => {
    // capacity 12, open 2 + pipeline 3 → room for 7
    const r = validateProposal(state(), { effects: [], pipeline: [pipe("p-new", 10)], assumptions: [financing(50_000_000)] }, ctx);
    expect(r.adjusted.pipeline?.[0].stores).toBe(7);
    expect(rules(r)).toContain("capacity:adjusted");
  });

  it("allows it with a matching capacity change in the same proposal", () => {
    const r = validateProposal(
      state(),
      {
        effects: [eff("company.operating.logisticsCapacityStores", "add", 40)],
        pipeline: [pipe("p-new", 10)],
        assumptions: [financing(50_000_000)],
      },
      ctx,
    );
    expect(r.adjusted.pipeline?.[0].stores).toBe(10);
    expect(r.violations.filter((v) => v.rule === "capacity")).toHaveLength(0);
  });

  it("an explicit justification turns it into a warning", () => {
    const r = validateProposal(
      state(),
      { effects: [], pipeline: [pipe("p-new", 10)], assumptions: [financing(50_000_000)], justifications: { capacity: "3PL partner serves extra stores" } },
      ctx,
    );
    expect(r.adjusted.pipeline?.[0].stores).toBe(10);
    // 10 × 1.5M also exceeds uncommitted cash, so it leans on the financing assumption too.
    expect(rules(r)).toEqual(["capacity:warning", "capital:warning"]);
  });
});

describe("U7 rule 3: actions that take time can't produce immediate results", () => {
  it("pushes openings to at least the pack lead time after the decision", () => {
    const r = validateProposal(state(), { effects: [], pipeline: [pipe("p-new", 1, 0, 0)] }, ctx);
    expect(r.adjusted.pipeline?.[0].opensRound).toBe(1);
    expect(rules(r)).toEqual(["lead_time:adjusted"]);
  });

  it("does not allow back-dated decisions", () => {
    const s = { ...state(), meta: { ...state().meta, round: 3 } };
    const r = validateProposal(s, { effects: [], pipeline: [pipe("p-new", 1, 1, 2)] }, ctx);
    expect(r.adjusted.pipeline?.[0]).toMatchObject({ decidedRound: 3, opensRound: 4 });
  });

  it("immediate store counts can't be written directly", () => {
    const r = validateProposal(state(), { effects: [eff("company.kpis.storesOpen", "add", 5)] }, ctx);
    expect(r.adjusted.effects).toHaveLength(0);
    expect(r.ok).toBe(false);
  });

  it("a justification (e.g. acquired existing stores) turns it into a warning", () => {
    const r = validateProposal(state(), { effects: [], pipeline: [pipe("p-new", 1, 0, 0)], justifications: { leadTime: "acquired operating stores" } }, ctx);
    expect(r.adjusted.pipeline?.[0].opensRound).toBe(0);
    expect(rules(r)).toEqual(["lead_time:warning"]);
  });
});

describe("U7 rule 4: stakeholders can't react to information they don't have", () => {
  const reaction = (reactsTo: string[], observedPaths?: string[]): Proposal => ({
    actorId: "comp-a",
    effects: [eff("actors.comp-a.kpis.priceIndex", "mul", 0.95)],
    reactsTo,
    ...(observedPaths ? { observedPaths } : {}),
  });

  it("rejects a competitor reacting to a private landlord deal", () => {
    const r = validateProposal(state(), reaction(["e-rent"]), ctx);
    expect(r.ok).toBe(false);
    expect(r.adjusted.effects).toEqual([]);
    expect(rules(r)).toEqual(["visibility:rejected"]);
  });

  it("strips invisible references but keeps a reaction to public information", () => {
    const r = validateProposal(state(), reaction(["e-move", "e-rent"]), ctx);
    expect(r.adjusted.reactsTo).toEqual(["e-move"]);
    expect(r.adjusted.effects).toHaveLength(1);
    expect(rules(r)).toEqual(["visibility:adjusted"]);
  });

  it("rejects reasoning on the company's hidden cash", () => {
    const r = validateProposal(state(), reaction([], ["company.kpis.cash"]), ctx);
    expect(r.adjusted.effects).toEqual([]);
    expect(rules(r)).toEqual(["visibility:rejected"]);
  });

  it("the counterparty and internal departments may see what concerns them", () => {
    expect(validateProposal(state(), { actorId: "landlords", effects: [], reactsTo: ["e-rent"] }, ctx).ok).toBe(true);
    expect(validateProposal(state(), { actorId: "cfo", effects: [], reactsTo: ["e-rent"], observedPaths: ["company.kpis.cash"] }, ctx).ok).toBe(true);
  });
});

describe("U7 rule 5: earlier commitments stay in force", () => {
  it("rejects silently cancelling an active contract", () => {
    const r = validateProposal(state(), { effects: [], commitmentChanges: [{ commitmentId: "lease-1", action: "cancel" }] }, ctx);
    expect(r.ok).toBe(false);
    expect(r.adjusted.commitmentChanges).toEqual([]);
    expect(rules(r)).toEqual(["commitments:rejected"]);
  });

  it("allows it with the counterparty's agreement, or by paying an exit cost (which needs funds)", () => {
    expect(
      validateProposal(state(), { effects: [], commitmentChanges: [{ commitmentId: "lease-1", action: "cancel", agreedBy: "landlords" }] }, ctx).ok,
    ).toBe(true);
    const paid = validateProposal(state(), { effects: [], commitmentChanges: [{ commitmentId: "lease-1", action: "cancel", exitCost: 500_000 }] }, ctx);
    expect(paid.ok).toBe(true);
    expect(paid.adjusted.spend?.map((s) => s.id)).toEqual(["exit-lease-1"]);
    const tooExpensive = validateProposal(state(), { effects: [], commitmentChanges: [{ commitmentId: "lease-1", action: "cancel", exitCost: 50_000_000 }] }, ctx);
    expect(tooExpensive.ok).toBe(false);
    expect(tooExpensive.adjusted.commitmentChanges).toEqual([]);
  });

  it("enforces bounds in commitment terms (e.g. a price-protection promise)", () => {
    const s = state();
    s.company.commitments.push({
      id: "price-protect",
      kind: "pricing",
      description: "Price protection for key accounts",
      madeRound: 0,
      untilRound: 4,
      terms: { "min:company.kpis.priceIndex": 0.95 },
      status: "active",
    });
    const r = validateProposal(s, { effects: [eff("company.kpis.priceIndex", "set", 0.9)] }, ctx);
    expect(rules(r)).toEqual(["commitments:adjusted"]);
    expect(r.adjusted.effects).toEqual([expect.objectContaining({ path: "company.kpis.priceIndex", op: "set", value: 0.95 })]);
    // Expired commitments no longer bind.
    const later = { ...s, meta: { ...s.meta, round: 5 } };
    expect(validateProposal(later, { effects: [eff("company.kpis.priceIndex", "set", 0.9)] }, ctx).ok).toBe(true);
  });
});

describe("U7 rule 6: financial consequences must follow from assumptions and formulas", () => {
  it("rejects direct writes to derived financial KPIs", () => {
    const r = validateProposal(state(), { effects: [eff("company.kpis.revenueQ", "add", 1_000_000), eff("company.kpis.cash", "set", 1e9)] }, ctx);
    expect(r.adjusted.effects).toEqual([]);
    expect(rules(r)).toEqual(["formulas:rejected", "formulas:rejected"]);
  });

  it("financing inflows need a stated financing assumption and are capped by its value", () => {
    const none = validateProposal(state(), { effects: [eff("company.operating.financingQ", "add", 20_000_000)] }, ctx);
    expect(none.adjusted.effects).toEqual([]);
    expect(rules(none)).toEqual(["formulas:rejected"]);
    const capped = validateProposal(state(), { effects: [eff("company.operating.financingQ", "add", 20_000_000)], assumptions: [financing(5_000_000)] }, ctx);
    expect(capped.adjusted.effects[0].value).toBe(5_000_000);
    expect(rules(capped)).toEqual(["formulas:adjusted"]);
    const ok = validateProposal(state(), { effects: [eff("company.operating.financingQ", "add", 5_000_000)], assumptions: [financing()] }, ctx);
    expect(ok.ok).toBe(true);
  });

  it("rejects non-whitelisted paths and nonsensical spend amounts", () => {
    const r = validateProposal(state(), { effects: [eff("company.secret", "set", 1)], spend: [{ id: "x", amount: -5, purpose: "?" }] }, ctx);
    expect(r.adjusted.effects).toEqual([]);
    expect(r.adjusted.spend).toEqual([]);
    expect(r.violations.map((v) => v.rule).sort()).toEqual(["formulas", "whitelist"]);
  });
});

describe("validated proposals", () => {
  it("a clean proposal passes untouched and the adjusted effects apply without rejections", () => {
    const p: Proposal = { actorId: "comp-a", effects: [eff("actors.$self.kpis.priceIndex", "mul", 0.95)], reactsTo: ["e-move"], scope: ["actors.$self.*"] };
    const r = validateProposal(state(), p, ctx);
    expect(r).toMatchObject({ ok: true, violations: [] });
    expect(r.adjusted).toEqual(p);
    expect(applyEffects(state(), r.adjusted.effects, ctx, { actorId: "comp-a" }).rejected).toEqual([]);
  });

  it("never mutates the state or the proposal", () => {
    const s = state();
    const snap = structuredClone(s);
    const p: Proposal = { effects: [eff("company.kpis.cash", "set", 1)], pipeline: [pipe("p-new", 30, 0, 0)] };
    const psnap = structuredClone(p);
    validateProposal(s, p, ctx);
    expect(s).toEqual(snap);
    expect(p).toEqual(psnap);
  });

  it("violations are logged as a consistency event", () => {
    const r = validateProposal(state(), { actorId: "comp-a", effects: [], reactsTo: ["e-rent"] }, ctx);
    const s = logViolations(state(), r.violations, { source: "director", actorId: "comp-a", wave: 1 });
    const last = s.eventLog.at(-1)!;
    expect(last.type).toBe("consistency");
    expect(last.description).toMatch(/visibility/);
    expect(logViolations(state(), [], {}).eventLog).toHaveLength(2);
  });
});
