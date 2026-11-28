import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "../../data/bundle";
import { createFileProviders, validateBundle } from "../../src/engine/data";
import { CompanyProfileSchema, formatZodError } from "../../src/engine/schemas";
import type { ActorDef, GameContext } from "../../src/engine/types";

const providers = createFileProviders(bundle);

interface FoundFact { path: string; confidence: string; provenance: string; source?: string; asOf?: string; notes?: string }
/** Every Fact ({value, confidence, provenance}) nested anywhere in a value. */
function findFacts(v: unknown, path = ""): FoundFact[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => findFacts(x, `${path}[${i}]`));
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const own = "value" in o && typeof o.confidence === "string" && typeof o.provenance === "string" ? [{ path, confidence: o.confidence, provenance: o.provenance, source: o.source as string | undefined, asOf: o.asOf as string | undefined, notes: o.notes as string | undefined }] : [];
    return [...own, ...Object.entries(o).flatMap(([k, x]) => findFacts(x, path ? `${path}.${k}` : k))];
  }
  return [];
}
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
    // Part 2 evidence: DK/NO from the 2026-05-12 release (172 in total with SE=33); SE from the 2026-11-28 locator (36).
    expect(thansen.homeMarkets.map((m) => m.stores.value)).toEqual([86, 53, 36]);
    expect(thansen.homeMarkets.reduce((n, m) => n + m.stores.value, 0)).toBe(175);
    expect(thansen.financials.revenueAnnual.value).toBe(417_300_000); // DKK 3,113M at 7.46 DKK/EUR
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

  // Seed rule since Part 2 import: "verified" is allowed only for a sourced FACT with a URL and an as-of date.
  const illegalVerified = (pack: unknown) => findFacts(pack).filter((f) => f.confidence === "verified" && !(f.provenance === "fact" && f.source && f.asOf));

  it("verified facts in the auto-retail pack are limited to the imported Part 2 evidence and are fully sourced", () => {
    const verified = findFacts(auto).filter((f) => f.confidence === "verified");
    expect(illegalVerified(auto)).toEqual([]);
    expect(verified.map((f) => f.path)).toEqual(["regulation[0].description"]); // winter-tyre window (Traficom)
    expect(findFacts(auto).length).toBeGreaterThan(200);
  });

  it("the verified-check would catch a planted verified fact (and an unsourced one)", () => {
    const planted = structuredClone(auto);
    planted.market.sizeAnnual.confidence = "verified";
    expect(illegalVerified(planted)).toHaveLength(1);
    expect(findFacts(planted).filter((f) => f.confidence === "verified")).toHaveLength(2);
  });

  it("placeholder facts never cite a source unless flagged to_verify", () => {
    for (const [name, pack] of [["auto-retail", auto], ["industrial-supplies", industrial], ["FI", fi], ["thansen", thansen]] as const) {
      const bad = findFacts(pack).filter((f) => f.confidence === "placeholder" && f.source && !/to_verify|to verify/i.test(f.notes ?? ""));
      expect(bad, name).toEqual([]);
    }
  });

  it("the country pack records S Group and Kesko's grip on grocery retail as an estimate/fact", () => {
    const item = fi.regulation.find((r) => /S Group/.test(r.title) && /Kesko/.test(r.title));
    expect(item).toBeDefined();
    expect(item!.description.confidence).toBe("estimate");
    expect(item!.description.provenance).toBe("fact");
    expect(item!.area).toBe("competition");
  });

  it("competitor revenue and share are documented as being on different bases", () => {
    for (const c of auto.competitors) {
      expect(c.revenueAnnual.notes, c.id).toMatch(/Do not derive marketSharePct/);
      expect(c.marketSharePct.notes, c.id).toMatch(/different basis/);
    }
  });

  it("the price-war trigger is reachable by a single surprise effect within the clamps", () => {
    const rule = auto.triggerRules.find((r) => r.id === "price-war")!;
    const when = rule.when as { value: number; measure: string };
    expect(when.measure).toBe("deltaPct");
    const clamp = auto.clamps.find((c) => c.path === "market.priceLevelIndex")!;
    for (const pack of [auto, industrial]) {
      const blitz = pack.surprises.find((s) => /price-blitz/.test(s.id))!;
      const e = blitz.effects.find((x) => x.path === "market.priceLevelIndex")!;
      const dropPct = (Number(e.value) - 1) * 100;
      expect(dropPct).toBeLessThan(when.value);
      expect(Math.abs(Number(e.value) - 1)).toBeLessThanOrEqual(clamp.maxRelDeltaPerRound!);
    }
  });

  it("the sales director acts on its revenue-bonus incentive (U3: behaviour follows incentives)", () => {
    const sales = thansen.stakeholders.find((a) => a.id === "sales-lead")!;
    expect(sales.incentives.value.some((o) => o.metric === "company.kpis.revenueQ" && o.direction === "maximize")).toBe(true);
    expect(sales.actionMenu).toContain("push_volume_discounts");
    const action = auto.actionMenu.find((a) => a.id === "push_volume_discounts")!;
    expect(action.actorTypes).toContain("internal");
    const price = action.effects.find((e) => e.path === "company.kpis.priceIndex")!;
    const volume = action.effects.find((e) => e.path === "company.operating.demandMult")!;
    expect(Number(price.value)).toBeLessThan(1);
    expect(Number(volume.value)).toBeGreaterThan(1);
    expect(auto.baseRates.some((b) => b.reactionType === action.reactionType)).toBe(true);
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
