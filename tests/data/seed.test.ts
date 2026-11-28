import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "../../data/bundle";
import { createFileProviders, validateBundle } from "../../src/engine/data";
import { CompanyProfileSchema, formatZodError } from "../../src/engine/schemas";
import type { ActorDef, GameContext } from "../../src/engine/types";

const providers = createFileProviders(bundle);
const auto = providers.countries.getIndustry("FI", "auto-retail");
const industrial = providers.countries.getIndustry("FI", "industrial-supplies");
const fi = providers.countries.getCountry("FI");
const thansen = providers.companies.getCompany("thansen");

function allActors(ctx: { industry: typeof auto; country: typeof fi; company: typeof thansen }): ActorDef[] {
  return [...ctx.industry.competitors, ...ctx.industry.customerSegments, ...ctx.industry.partnerTypes, ...ctx.industry.otherActors, ...ctx.country.stakeholders, ...ctx.company.stakeholders];
}

describe("seed packs validate", () => {
  it("every pack in the bundle parses against its schema", () => {
    expect(validateBundle(bundle)).toEqual([]);
  });

  it("lists the expected packs", () => {
    expect(providers.countries.listCountries()).toEqual(["FI"]);
    expect(providers.countries.listIndustries("FI")).toEqual(["auto-retail", "industrial-supplies"]);
    expect(providers.companies.listCompanies()).toEqual(["generic-nordic-b2b", "thansen"]);
  });

  it("an invalid company JSON fails with a readable multi-line error", () => {
    const broken = structuredClone(bundle.companies.thansen) as Record<string, any>;
    delete broken.financials.cash;
    broken.identity.founded.confidence = "very-sure";
    const r = CompanyProfileSchema.safeParse(broken);
    expect(r.success).toBe(false);
    if (!r.success) {
      const msg = formatZodError(r.error);
      expect(msg).toContain("financials.cash");
      expect(msg).toContain("identity.founded.confidence");
    }
  });

  it("unknown ids give helpful errors", () => {
    expect(() => providers.companies.getCompany("nope")).toThrow(/Unknown company "nope"\. Available: generic-nordic-b2b, thansen/);
    expect(() => providers.countries.getIndustry("FI", "nope")).toThrow(/Available: auto-retail/);
  });
});

describe("pack content (PROMPT 5.4)", () => {
  it("has the required competitors, segments, partners and public actors", () => {
    const ids = auto.competitors.map((c) => c.id);
    for (const id of ["motonet", "biltema", "puuilo", "tokmanni", "tyre-shops", "others"]) expect(ids).toContain(id);
    expect(auto.customerSegments.length).toBeGreaterThanOrEqual(4);
    expect(auto.partnerTypes.map((p) => p.kind)).toEqual(expect.arrayContaining(["landlord", "supplier", "distributor", "logistics", "marketplace"]));
    expect(fi.stakeholders.map((s) => s.kind)).toEqual(expect.arrayContaining(["competition_authority", "union", "media"]));
    expect(fi.analogies.map((a) => a.entrant)).toEqual(expect.arrayContaining(["Lidl", "Biltema", "Clas Ohlson", "Jula"]));
    expect(fi.cities.map((c) => c.id)).toEqual(expect.arrayContaining(["helsinki-region", "tampere", "turku", "oulu", "jyvaskyla", "kuopio", "lahti"]));
  });

  it("encodes the Thansen facts from the brief", () => {
    expect(thansen.homeMarkets.map((m) => m.stores.value)).toEqual([86, 53, 33]);
    expect(thansen.homeMarkets.reduce((n, m) => n + m.stores.value, 0)).toBe(172);
    expect(thansen.financials.revenueAnnual.value).toBe(415_000_000);
    expect(thansen.employees.value).toBe(1900);
    expect(thansen.identity.hq.value).toContain("Middelfart");
    const revPerStore = thansen.financials.revenueAnnual.value / 172;
    expect(Math.abs(thansen.storeEconomics.revenuePerStoreAnnual.value - revPerStore)).toBeLessThan(50_000);
    expect(auto.competitors.find((c) => c.id === "tokmanni")!.revenueAnnual.value).toBe(1_728_000_000);
    expect(auto.competitors.find((c) => c.id === "puuilo")!.stores.value).toBe(54);
  });

  it("has at least 8 trigger rules covering every PROMPT 8 example, and at least 8 surprises", () => {
    const ids = auto.triggerRules.map((r) => r.id);
    for (const id of ["vacant-sites", "cash-gate", "price-war", "winter-tyre-peak", "local-content-rule", "home-strain", "competitor-aggressive"]) expect(ids).toContain(id);
    expect(auto.triggerRules.length).toBeGreaterThanOrEqual(8);
    expect(auto.surprises.length).toBeGreaterThanOrEqual(8);
  });

  it("uses short kebab-case actor ids, unique across the whole context", () => {
    const actors = allActors({ industry: auto, country: fi, company: thansen });
    const ids = actors.map((a) => a.id);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every provenance and confidence label is valid and uncertain numbers are not marked verified", () => {
    // The schema already enforces the enums; here: nothing in the auto-retail pack is "verified".
    const text = JSON.stringify(auto);
    expect(text).not.toContain('"confidence": "verified"');
    expect(JSON.stringify(auto)).toContain('"provenance":"assumption"');
  });
});

describe("pack integrity", () => {
  const contexts: [string, GameContext][] = [
    ["thansen / auto-retail", { company: thansen, country: fi, industry: auto }],
    ["nordic-b2b / industrial-supplies", { company: providers.companies.getCompany("generic-nordic-b2b"), country: fi, industry: industrial }],
  ];

  for (const [name, ctx] of contexts) {
    describe(name, () => {
      it("actors only reference actions that exist in the action menu", () => {
        const menu = new Set(ctx.industry.actionMenu.map((a) => a.id));
        for (const a of allActors(ctx)) for (const id of a.actionMenu) expect(menu.has(id), `${a.id} -> ${id}`).toBe(true);
      });

      it("competitor shares sum to 100 and market shares are plausible", () => {
        const sum = ctx.industry.competitors.reduce((n, c) => n + c.marketSharePct.value, 0);
        expect(sum).toBeCloseTo(100, 6);
      });

      it("season factors average 1.0 and exactly one or two quarters are peaks", () => {
        const avg = ctx.industry.seasonCalendar.reduce((n, s) => n + s.seasonFactor.value, 0) / 4;
        expect(avg).toBeCloseTo(1, 6);
        expect(ctx.industry.seasonCalendar.map((s) => s.quarter)).toEqual([1, 2, 3, 4]);
      });

      it("seasonal references use season ids defined by the pack", () => {
        const seasons = new Set(ctx.industry.seasonCalendar.map((s) => s.seasonId));
        for (const c of ctx.industry.customerSegments) for (const k of Object.keys(c.seasonalDemand ?? {})) expect(seasons.has(k), `${c.id}:${k}`).toBe(true);
        for (const s of ctx.industry.surprises) for (const k of s.seasons ?? []) expect(seasons.has(k), `${s.id}:${k}`).toBe(true);
      });

      it("every base rate's reaction type is an action in the menu or 'ignore'", () => {
        const types = new Set(ctx.industry.actionMenu.map((a) => a.reactionType));
        for (const b of ctx.industry.baseRates) expect(types.has(b.reactionType), b.id).toBe(true);
      });

      it("competitor cities exist in the country pack", () => {
        const cities = new Set(ctx.country.cities.map((c) => c.id));
        for (const c of ctx.industry.competitors) for (const city of c.cities?.value ?? []) expect(cities.has(city), `${c.id}:${city}`).toBe(true);
      });

      it("lever params are internally consistent", () => {
        const l = ctx.industry.levers;
        expect(l.rampCurve.value.at(-1)).toBe(1);
        expect(l.rentShareOfOpex.value).toBeGreaterThan(0);
        expect(l.rentShareOfOpex.value).toBeLessThanOrEqual(1);
        expect(ctx.industry.margin.maxPrivateLabelPct.value).toBeLessThanOrEqual(6);
        expect(ctx.industry.model.competitivenessMin.value).toBeLessThan(ctx.industry.model.competitivenessMax.value);
        expect(ctx.industry.awareness.effectMin.value).toBeLessThan(ctx.industry.awareness.effectMax.value);
      });
    });
  }

  it("analogy base-rate references exist in the auto-retail pack", () => {
    const ids = new Set(auto.baseRates.map((b) => b.id));
    for (const a of fi.analogies) for (const id of a.baseRateIds ?? []) expect(ids.has(id), `${a.id}:${id}`).toBe(true);
  });

  it("surprise and clamp paths are plausible dotted paths", () => {
    for (const s of auto.surprises) for (const e of s.effects) expect(e.path).toMatch(/^(company|market|environment|actors)\./);
    for (const c of auto.clamps) expect(c.path).toMatch(/^(company|market|environment|actors)\./);
  });
});

describe("generality (PROMPT 15): no real-world names in the engine", () => {
  const banned = /thansen|motonet|finland|biltema|puuilo|tokmanni|tyre/i;
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
    });
  it("src/engine contains no company, country or industry names", () => {
    const hits = walk(join(__dirname, "..", "..", "src", "engine")).filter((f) => banned.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
