// Part 2 evidence import (Task 15): the packs carry the verified values from research/recon-finland/evidence.json
// with source and as-of, and every evidence row is accounted for (imported, annotated or "not yet modelled").
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "../../data/bundle";
import { createFileProviders } from "../../src/engine/data";

interface Row { id: string; value: any; unit: string; asOf: string; sourceUrl: string; provenance: string }
const rows: Row[] = JSON.parse(readFileSync(join(__dirname, "..", "..", "research", "recon-finland", "evidence.json"), "utf8"));
const byId = new Map(rows.map((r) => [r.id, r]));

const providers = createFileProviders(bundle);
const auto = providers.countries.getIndustry("FI", "auto-retail");
const fi = providers.countries.getCountry("FI");
const thansen = providers.companies.getCompany("thansen");

interface Found { path: string; fact: Record<string, any> }
function facts(v: unknown, path = ""): Found[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => facts(x, `${path}[${i}]`));
  if (v && typeof v === "object") {
    const o = v as Record<string, any>;
    const own = "value" in o && typeof o.confidence === "string" && typeof o.provenance === "string" ? [{ path, fact: o }] : [];
    return [...own, ...Object.entries(o).flatMap(([k, x]) => facts(x, path ? `${path}.${k}` : k))];
  }
  return [];
}
const packs: [string, unknown][] = [["auto-retail", auto], ["FI", fi], ["thansen", thansen]];

/** Where each of the 17 rows went. "not modelled" rows are listed in data/README.md ("Evidence import"). */
const COVERAGE: Record<string, "imported" | "annotated" | "not modelled"> = {
  "thansen-net-revenue-fy2025": "imported",
  "thansen-store-footprint-may": "imported",
  "thansen-se-locator-nov": "imported",
  "thansen-se-target-2026": "imported",
  "thansen-sweden-entry": "imported",
  "motonet-vaasa": "imported",
  "biltema-vaasa": "imported",
  "puuilo-vaasa": "imported",
  "fi-city-passenger-cars": "not modelled",
  "fi-winter-tyres": "imported",
  "motonet-two-city-footprint": "annotated",
  "puuilo-opening-investment": "imported",
  "puuilo-opening-payback": "not modelled",
  "motonet-wd40-450ml": "annotated",
  "puuilo-wd40-450ml": "annotated",
  "fi-commerce-b-year2-wage": "annotated",
  "fi-general-vat": "imported",
};

describe("Part 2 evidence import", () => {
  it("every evidence row is accounted for, and the README lists the not-yet-modelled ones", () => {
    expect(rows).toHaveLength(17);
    expect([...byId.keys()].sort()).toEqual(Object.keys(COVERAGE).sort());
    const readme = readFileSync(join(__dirname, "..", "..", "data", "README.md"), "utf8");
    for (const [id, status] of Object.entries(COVERAGE)) if (status !== "imported") expect(readme, id).toContain(id);
  });

  it("every fact tagged [part2:<id>] cites an existing row and carries source + asOf matching it", () => {
    let tagged = 0;
    for (const [name, pack] of packs) {
      for (const { path, fact } of facts(pack)) {
        const ids = [...String(fact.notes ?? "").matchAll(/\[part2:([a-z0-9-]+)\]/g)].map((m) => m[1]!);
        for (const id of ids) {
          tagged++;
          expect(byId.has(id), `${name}:${path} cites unknown row ${id}`).toBe(true);
        }
        if (ids.length) {
          expect(fact.source, `${name}:${path} source`).toMatch(/^https:\/\//);
          expect(fact.asOf, `${name}:${path} asOf`).toBeTruthy();
          // The URL is the row's own source (one of the cited rows) except where several rows back one fact.
          const urls = ids.map((id) => byId.get(id)!.sourceUrl);
          expect(urls.some((u) => u === fact.source) || ids.length > 1, `${name}:${path} source differs from row`).toBe(true);
        }
      }
    }
    expect(tagged).toBeGreaterThanOrEqual(15);
  });

  it("every verified fact in the packs is a sourced fact with an as-of date", () => {
    for (const [name, pack] of packs) {
      for (const { path, fact } of facts(pack).filter((f) => f.fact.confidence === "verified")) {
        if (path.startsWith("identity.homeCountry")) continue; // seed fact predating Part 2 (company home country)
        expect(fact.provenance, `${name}:${path}`).toBe("fact");
        expect(fact.source, `${name}:${path}`).toBeTruthy();
        expect(fact.asOf, `${name}:${path}`).toBeTruthy();
      }
    }
  });

  it("imported values equal the evidence", () => {
    const ev = (id: string) => byId.get(id)!.value;
    const fp = ev("thansen-store-footprint-may");
    const stores = Object.fromEntries(thansen.homeMarkets.map((m) => [m.countryCode, m.stores.value]));
    expect(stores.DK).toBe(fp.DK);
    expect(stores.NO).toBe(fp.NO);
    expect(fp.DK + fp.NO + fp.SE).toBe(fp.total);
    expect(stores.SE).toBe(ev("thansen-se-locator-nov")); // the November locator supersedes the May count for Sweden
    expect(thansen.strategicGoals.find((g) => g.id === "sweden-40-2026")!.value).toContain(String(ev("thansen-se-target-2026")));
    // DKK 3,113M at 7.46 DKK/EUR, stated in the notes.
    expect(Math.abs((thansen.financials.revenueAnnual.value * 7.46) / 1e6 - ev("thansen-net-revenue-fy2025"))).toBeLessThan(1);
    expect(thansen.financials.revenueAnnual.notes).toMatch(/7\.46/);
    expect(fi.taxes.vatPct.value).toBe(ev("fi-general-vat"));
    expect(auto.levers.capexPerStore.value).toBe(ev("puuilo-opening-investment").capex + ev("puuilo-opening-investment").inventory);
    expect(thansen.storeEconomics.capexPerStore.value).toBe(auto.levers.capexPerStore.value);
    // The wage floor is annotated, not applied: the assumed average stays above it.
    expect(fi.labour.typicalMonthlyWage.value).toBeGreaterThan(ev("fi-commerce-b-year2-wage"));
    expect(fi.labour.typicalMonthlyWage.notes).toContain("2,101");
  });

  it("winter-tyre window and Vaasa footprint are recorded and cross-referenced", () => {
    const w = byId.get("fi-winter-tyres")!.value;
    expect(w.startMonthDay).toBe("11-01");
    expect(w.endMonthDay).toBe("03-31");
    for (const f of [fi.regulation.find((r) => r.id === "winter-tyres")!.description, auto.regulation.find((r) => r.id === "winter-tyre-season")!.description]) {
      expect(f.value).toMatch(/1 Nov - 31 Mar/);
      expect(f.confidence).toBe("verified");
    }
    expect(fi.cities.map((c) => c.id)).toContain("vaasa");
    for (const id of ["motonet", "biltema", "puuilo"]) expect(auto.competitors.find((c) => c.id === id)!.cities!.value).toContain("vaasa");
    expect(auto.competitors.find((c) => c.id === "motonet")!.cities!.value).toContain("tampere");
  });

  it("Vaasa is a pilot-able city with placeholders clearly labelled, and winter-tyre seasonFactors stay placeholders", () => {
    const vaasa = fi.cities.find((c) => c.id === "vaasa")!;
    for (const f of [vaasa.population, vaasa.rentIndex, vaasa.catchmentPopulation!]) expect(f.confidence).toBe("placeholder");
    for (const s of auto.seasonCalendar) expect(s.seasonFactor.confidence).toBe("placeholder");
  });
});
