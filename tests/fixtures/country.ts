import type { CountryPack } from "../../src/engine/types";
import { actorBase, fact } from "./fact";

/** Fictional country "Testland" (XA), test currency XTS. */
export const testCountry: CountryPack = {
  meta: { id: "XA", version: "0.1.0", label: "curated", updatedAt: "2026-11-28", title: "Testland (fixture)" },
  countryCode: "XA",
  name: "Testland",
  currency: "XTS",
  languages: fact(["testish"]),
  macro: {
    gdp: fact(200_000_000_000),
    gdpGrowthPct: fact(1.2),
    inflationPct: fact(2.0),
    interestRatePct: fact(2.5),
    consumerConfidence: fact(0),
  },
  taxes: { vatPct: fact(24), corporateTaxPct: fact(20) },
  labour: {
    collectiveAgreements: fact(["Retail agreement"]),
    typicalMonthlyWage: fact(2_600),
    employerCostPct: fact(22),
    holidayPay: fact("Holiday bonus of 50% of holiday wages"),
  },
  regulation: [
    {
      id: "language",
      area: "language",
      title: "Language requirement",
      description: fact("Product information must be in the local language"),
    },
  ],
  consumer: { traits: fact(["price conscious", "loyal to domestic chains"]), onlineShoppingPct: fact(15) },
  seasonality: fact("Strong peak in Q4"),
  cities: [
    { id: "alpha-city", name: "Alpha City", region: "North", population: fact(600_000), retailCentres: fact(["Alpha Mall"]), rentIndex: fact(1.3) },
    { id: "beta-town", name: "Beta Town", region: "South", population: fact(150_000), retailCentres: fact(["Beta Park"]), rentIndex: fact(0.9) },
  ],
  media: { outlets: fact(["Testland Daily"]), baselineSentiment: fact(0) },
  trustedSources: [{ id: "stats-xa", name: "Testland Statistics", kind: "statistics" }],
  analogies: [
    {
      id: "entrant-x",
      entrant: "Entrant X",
      origin: fact("Elsewhere"),
      sector: "general retail",
      year: fact(2015),
      entryMode: fact("greenfield"),
      whatHappened: fact("Opened 10 stores in 2 years, broke even in year 3"),
      incumbentReaction: fact("Leader matched prices in overlapping categories"),
      outcome: fact("mixed" as const),
      lessons: fact(["Expect a price response within a quarter"]),
      baseRateIds: ["br-price-match"],
    },
  ],
  stakeholders: [
    { ...actorBase("authority", "Competition Authority", "regulator", "green", "regulator", ["inspection", "ignore"]), kind: "competition_authority" },
    { ...actorBase("union", "Retail Union", "public", "green", "public", ["ignore"]), kind: "union" },
  ],
};
