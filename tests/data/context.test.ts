import { describe, expect, it } from "vitest";
import { bundle } from "../../data/bundle";
import {
  DataError,
  createFileProviders,
  createFirecrawlResearchProvider,
  createMockResearchProvider,
  createResearchProvider,
  createRetriever,
  parseAgentId,
  resolveContext,
} from "../../src/engine/data";
import { testWorldState } from "../fixtures";

const providers = createFileProviders(bundle);

describe("resolveContext", () => {
  it("resolves the demo company, country and industry", () => {
    const ctx = resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, providers);
    expect(ctx.company.identity.name).toBe("Thansen");
    expect(ctx.country.countryCode).toBe("FI");
    expect(ctx.industry.industryId).toBe("auto-retail");
    expect(ctx.industry.competitors.map((c) => c.id)).toContain("motonet");
  });

  it("the second company + second pack resolve with no code changes and change the actors and numbers", () => {
    const a = resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, providers);
    const b = resolveContext({ companyId: "generic-nordic-b2b", countryCode: "FI", industryId: "industrial-supplies" }, providers);
    expect(b.company.identity.name).toBe("Nordvik Industrial Supply");
    expect(b.industry.competitors.map((c) => c.id)).not.toContain("motonet");
    expect(b.industry.competitors.length).toBeGreaterThanOrEqual(3);
    expect(b.industry.levers.matureRevenuePerStoreQ.value).not.toBe(a.industry.levers.matureRevenuePerStoreQ.value);
    expect(b.industry.seasonCalendar.map((s) => s.seasonId)).not.toEqual(a.industry.seasonCalendar.map((s) => s.seasonId));
    expect(b.industry.meta.label).toBe("ai_generated_draft");
  });

  it("accepts an uploaded company as an object or a JSON string and validates it", () => {
    const raw = structuredClone(bundle.companies["generic-nordic-b2b"]) as Record<string, any>;
    raw.identity.name = "Uploaded Co";
    const ref = { countryCode: "FI", industryId: "industrial-supplies" };
    expect(resolveContext({ ...ref, companyJson: raw }, providers).company.identity.name).toBe("Uploaded Co");
    expect(resolveContext({ ...ref, companyJson: JSON.stringify(raw) }, providers).company.identity.name).toBe("Uploaded Co");

    delete raw.financials;
    expect(() => resolveContext({ ...ref, companyJson: raw }, providers)).toThrow(/uploaded company profile[\s\S]*financials/);
    expect(() => resolveContext({ ...ref, companyJson: "{not json" }, providers)).toThrow(DataError);
  });

  it("rejects unknown ids and a missing company reference", () => {
    expect(() => resolveContext({ companyId: "x", countryCode: "FI", industryId: "auto-retail" }, providers)).toThrow(/Unknown company/);
    expect(() => resolveContext({ companyId: "thansen", countryCode: "XX", industryId: "auto-retail" }, providers)).toThrow(/Unknown country/);
    expect(() => resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "x" }, providers)).toThrow(/Unknown industry/);
    expect(() => resolveContext({ countryCode: "FI", industryId: "auto-retail" } as never, providers)).toThrow(/companyId or companyJson/);
  });
});

describe("retriever", () => {
  const ctx = resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, providers);
  const retriever = createRetriever(ctx);
  const world = testWorldState();
  const ids = (agent: string, k = 30) => retriever.forAgent(agent, world, k).map((s) => s.id);
  const text = (agent: string, k = 40) => JSON.stringify(retriever.forAgent(agent, world, k));

  it("parses agent ids into roles and own actors", () => {
    expect(parseAgentId("competitor:motonet", ctx)).toEqual({ role: "competitor", actorId: "motonet" });
    expect(parseAgentId("competitor-tyre-shops", ctx)).toEqual({ role: "competitor", actorId: "tyre-shops" });
    expect(parseAgentId("competitor", ctx)).toEqual({ role: "competitor", actorId: undefined });
    expect(parseAgentId("customer_demand", ctx).role).toBe("customer");
    expect(parseAgentId("channel_partners", ctx).role).toBe("partner");
    expect(parseAgentId("regulator_public", ctx).role).toBe("regulator");
    expect(parseAgentId("cfo", ctx).role).toBe("cfo");
    expect(parseAgentId("red_team", ctx).role).toBe("red_team");
  });

  it("gives a competitor agent its own record first, not its rivals' records, and not the company's cash", () => {
    const got = retriever.forAgent("competitor:motonet", world, 12);
    expect(got[0]!.id).toBe("actor.motonet");
    const all = ids("competitor:motonet", 100);
    expect(all).not.toContain("actor.biltema");
    expect(all).not.toContain("company.financials");
    expect(all).not.toContain("company.strategy");
    expect(all).toContain("market.overview");
    expect(all.some((i) => i.startsWith("analogy."))).toBe(true);
    const everything = text("competitor:motonet", 100);
    expect(everything).not.toContain(`"value":${ctx.company.financials.cash.value},`);
    expect(everything).not.toContain("freely available group cash");
    expect(everything).not.toContain("sweden-priority");
  });

  it("gives the CFO financials and its own internal record", () => {
    const all = ids("cfo", 100);
    expect(all).toContain("company.financials");
    expect(all).toContain("actor.cfo");
    expect(all).not.toContain("actor.hr");
    expect(text("cfo", 100)).toContain(String(ctx.company.financials.cash.value));
  });

  it("keeps landlords' terms away from customers and regulators, and internal data from every external role", () => {
    for (const agent of ["customer_demand", "regulator_public", "channel_partners", "competitor:biltema", "environment"]) {
      expect(ids(agent, 100), agent).not.toContain("company.financials");
      expect(ids(agent, 100), agent).not.toContain("company.priorities");
    }
    expect(ids("customer_demand", 100)).not.toContain("actor.landlords");
    expect(ids("regulator_public", 100)).toContain("actor.kkv");
    expect(ids("channel_partners", 100)).toContain("actor.landlords");
  });

  it("gives the director and analyst everything relevant", () => {
    const d = ids("director", 200);
    expect(d).toContain("company.financials");
    expect(d).toContain("actor.motonet");
    expect(d).toContain("surprises.list");
    expect(ids("analyst", 200)).toContain("model.levers");
  });

  it("respects k, is deterministic and boosts slices matching the world", () => {
    expect(retriever.forAgent("director", world, 5)).toHaveLength(5);
    expect(retriever.forAgent("director", world, 0)).toHaveLength(0);
    expect(ids("director", 10)).toEqual(ids("director", 10));
    const w = structuredClone(world);
    w.meta.strategicQuestion = "Should we build a local distribution centre in Tampere?";
    const boosted = retriever.forAgent("operations", w, 3).map((s) => s.id);
    expect(boosted).toContain("company.logistics");
  });

  it("labels slices with confidence and provenance", () => {
    const s = retriever.forAgent("competitor:motonet", world, 3)[0]!;
    expect(s.confidence).toBe("placeholder");
    expect(s.provenance).toBe("assumption");
    expect(s.tags).toContain("actor:motonet");
  });
});

describe("research providers", () => {
  const ctx = resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, providers);

  it("mock research answers from analogies and base rates, deterministically", async () => {
    const r = createMockResearchProvider(ctx);
    const a = await r.search("How did Lidl enter and how did incumbents react with price cuts?");
    expect(a.length).toBeGreaterThan(0);
    expect(a.map((e) => e.ref)).toContain("lidl-fi");
    expect(a.every((e) => ["analogy", "data"].includes(e.kind))).toBe(true);
    expect(await r.search("How did Lidl enter and how did incumbents react with price cuts?")).toEqual(a);
  });

  it("mock research flags an unmatched query as an assumption", async () => {
    const r = await createMockResearchProvider(ctx).search("zzzz qqqq");
    expect(r).toHaveLength(1);
    expect(r[0]!.kind).toBe("assumption");
  });

  it("the Firecrawl stub throws 'not implemented' without a key", async () => {
    await expect(createFirecrawlResearchProvider({}).search("x")).rejects.toThrow(/not implemented/);
    expect(await createFirecrawlResearchProvider({ FIRECRAWL_API_KEY: "k" }).search("x")).toEqual([]);
  });

  it("createResearchProvider uses the mock without a key and falls back to it with one", async () => {
    const withoutKey = await createResearchProvider(ctx, {}).search("Lidl price match");
    const withKey = await createResearchProvider(ctx, { FIRECRAWL_API_KEY: "k" }).search("Lidl price match");
    expect(withKey).toEqual(withoutKey);
  });
});
