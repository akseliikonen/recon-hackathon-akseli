// GET /api/catalog: what the bundled data offers, with pack labels and fact-confidence counts.
import type { Confidence, CompanyProfile, CountryPack, IndustryPack, PackMeta } from "../engine/types";
import type { ProviderSet } from "../engine/data";
import type { Catalog, CatalogEntry } from "./types";

const LEVELS: Confidence[] = ["verified", "estimate", "assumption", "placeholder"];

/** Counts every `{ value, confidence, provenance }` fact in a pack by confidence level. */
export function countFacts(pack: unknown): Record<Confidence, number> {
  const counts = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Confidence, number>;
  const walk = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x === null || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if ("value" in o && "provenance" in o && typeof o.confidence === "string" && o.confidence in counts) {
      counts[o.confidence as Confidence]++;
      return;
    }
    Object.values(o).forEach(walk);
  };
  walk(pack);
  return counts;
}

function entry(id: string, name: string, meta: PackMeta, pack: unknown, description?: string): CatalogEntry {
  return {
    id,
    name,
    label: meta.label,
    version: meta.version,
    updatedAt: meta.updatedAt,
    ...((description ?? meta.description) ? { description: description ?? meta.description } : {}),
    confidence: countFacts(pack),
  };
}

function companySummary(c: CompanyProfile): string {
  const stores = c.homeMarkets.reduce((n, m) => n + m.stores.value, 0);
  const markets = c.homeMarkets.length;
  return `${stores} stores · ${markets} home market${markets === 1 ? "" : "s"}`;
}

export function buildCatalog(providers: ProviderSet): Catalog {
  const companies = providers.companies.listCompanies().map((id) => {
    const c: CompanyProfile = providers.companies.getCompany(id);
    return {
      ...entry(id, c.identity.name, c.meta, c, c.identity.description.value),
      homeCountry: c.identity.homeCountry.value,
      summary: companySummary(c),
      ...(c.defaultStrategicQuestion ? { defaultStrategicQuestion: c.defaultStrategicQuestion } : {}),
    };
  });
  const countries = providers.countries.listCountries().map((cc) => {
    const country: CountryPack = providers.countries.getCountry(cc);
    const industries = providers.countries.listIndustries(cc).map((industryId) => {
      const i: IndustryPack = providers.countries.getIndustry(cc, industryId);
      return { ...entry(industryId, i.name, i.meta, i, i.description), industryId };
    });
    return { ...entry(cc, country.name, country.meta, country), countryCode: cc, currency: country.currency, industries };
  });
  return { companies, countries };
}
