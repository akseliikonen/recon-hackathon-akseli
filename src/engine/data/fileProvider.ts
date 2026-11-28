// File-based providers: read a DataBundle (static JSON imports), validate with zod on first use.
import { CompanyProfileSchema, CountryPackSchema, IndustryPackSchema, formatZodError } from "../schemas";
import type { CompanyDataProvider, CompanyProfile, CountryDataProvider, CountryPack, IndustryPack } from "../types";
import type { DataBundle, ProviderSet } from "./providers";

/** Thrown for missing or invalid data; the message is readable for the UI and API errors. */
export class DataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataError";
  }
}

function parseOrThrow<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: unknown } }, raw: unknown, what: string): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new DataError(`Invalid ${what}:\n${formatZodError(r.error)}`);
  return r.data;
}

/** Validate an uploaded or bundled company profile. */
export function parseCompanyProfile(raw: unknown, what = "company profile"): CompanyProfile {
  return parseOrThrow(CompanyProfileSchema, raw, what);
}

/**
 * Providers over a bundle. Parsed packs are cached; treat the returned objects as read-only
 * (clone before mutating).
 */
export function createFileProviders(bundle: DataBundle): ProviderSet {
  const countryCache = new Map<string, CountryPack>();
  const industryCache = new Map<string, IndustryPack>();
  const companyCache = new Map<string, CompanyProfile>();

  const countries: CountryDataProvider = {
    listCountries: () => Object.keys(bundle.countries).sort(),
    listIndustries(cc) {
      const entry = bundle.countries[cc];
      return entry ? Object.keys(entry.industries).sort() : [];
    },
    getCountry(cc) {
      const cached = countryCache.get(cc);
      if (cached) return cached;
      const entry = bundle.countries[cc];
      if (!entry) throw new DataError(`Unknown country "${cc}". Available: ${Object.keys(bundle.countries).sort().join(", ") || "none"}`);
      const pack = parseOrThrow(CountryPackSchema, entry.country, `country pack "${cc}"`);
      countryCache.set(cc, pack);
      return pack;
    },
    getIndustry(cc, industryId) {
      const key = `${cc}/${industryId}`;
      const cached = industryCache.get(key);
      if (cached) return cached;
      const entry = bundle.countries[cc];
      if (!entry) throw new DataError(`Unknown country "${cc}". Available: ${Object.keys(bundle.countries).sort().join(", ") || "none"}`);
      const raw = entry.industries[industryId];
      if (raw === undefined) {
        throw new DataError(`Unknown industry "${industryId}" for country "${cc}". Available: ${Object.keys(entry.industries).sort().join(", ") || "none"}`);
      }
      const pack = parseOrThrow(IndustryPackSchema, raw, `industry pack "${key}"`);
      industryCache.set(key, pack);
      return pack;
    },
  };

  const companies: CompanyDataProvider = {
    listCompanies: () => Object.keys(bundle.companies).sort(),
    getCompany(id) {
      const cached = companyCache.get(id);
      if (cached) return cached;
      const raw = bundle.companies[id];
      if (raw === undefined) {
        throw new DataError(`Unknown company "${id}". Available: ${Object.keys(bundle.companies).sort().join(", ") || "none"}`);
      }
      const profile = parseOrThrow(CompanyProfileSchema, raw, `company profile "${id}"`);
      companyCache.set(id, profile);
      return profile;
    },
  };

  return { countries, companies };
}

/** Validate every pack in a bundle; returns one message per invalid pack (empty = all valid). */
export function validateBundle(bundle: DataBundle): string[] {
  const providers = createFileProviders(bundle);
  const errors: string[] = [];
  const attempt = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  };
  for (const cc of providers.countries.listCountries()) {
    attempt(() => providers.countries.getCountry(cc));
    for (const id of providers.countries.listIndustries(cc)) attempt(() => providers.countries.getIndustry(cc, id));
  }
  for (const id of providers.companies.listCompanies()) attempt(() => providers.companies.getCompany(id));
  return errors;
}
