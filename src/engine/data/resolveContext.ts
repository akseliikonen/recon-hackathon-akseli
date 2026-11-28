// Resolve a GameContextRef into the GameContext (company + country + industry) a game runs on.
import { GameContextRefSchema, formatZodError } from "../schemas";
import type { GameContext, GameContextRef } from "../types";
import { DataError, parseCompanyProfile } from "./fileProvider";
import type { ProviderSet } from "./providers";

/**
 * `companyJson` (an uploaded profile, object or JSON string) wins over `companyId`.
 * Throws DataError with a readable message for unknown ids or invalid uploads.
 */
export function resolveContext(ref: GameContextRef, providers: ProviderSet): GameContext {
  const parsed = GameContextRefSchema.safeParse(ref);
  if (!parsed.success) throw new DataError(`Invalid game context reference:\n${formatZodError(parsed.error)}`);
  const r = parsed.data;

  let company;
  if (r.companyJson !== undefined) {
    let raw: unknown = r.companyJson;
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch (e) {
        throw new DataError(`Uploaded company JSON is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    company = parseCompanyProfile(raw, "uploaded company profile");
  } else {
    company = providers.companies.getCompany(r.companyId as string);
  }

  const country = providers.countries.getCountry(r.countryCode);
  const industry = providers.countries.getIndustry(r.countryCode, r.industryId);
  if (industry.countryCode !== country.countryCode) {
    throw new DataError(`Industry pack "${r.industryId}" belongs to country "${industry.countryCode}", not "${country.countryCode}"`);
  }
  return { company, country, industry };
}
