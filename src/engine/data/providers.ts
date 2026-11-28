// Data provider interfaces (PROMPT §5.3) and the bundle shape the file provider reads.
// The interfaces themselves live in ../types.ts so every module shares one definition.
export type {
  CompanyDataProvider,
  CountryDataProvider,
  DataSnippet,
  ResearchProvider,
  Retriever,
} from "../types";

import type { CompanyDataProvider, CountryDataProvider } from "../types";

/**
 * Everything the file provider needs, as plain (unvalidated) JSON values.
 * `data/bundle.ts` builds one from static JSON imports; adding a pack = one import line there.
 */
export interface DataBundle {
  /** Country code → country pack + its industry packs (by industry id). */
  countries: Record<string, { country: unknown; industries: Record<string, unknown> }>;
  /** Company id → company profile. */
  companies: Record<string, unknown>;
}

/** The two providers `resolveContext` needs. */
export interface ProviderSet {
  countries: CountryDataProvider;
  companies: CompanyDataProvider;
}
