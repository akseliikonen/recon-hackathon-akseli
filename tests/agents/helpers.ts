// Shared helpers for agent tests: seed-pack contexts and World State 0.
import { bundle } from "../../data/bundle";
import { createFileProviders } from "../../src/engine/data";
import { buildInitialState } from "../../src/engine/world";
import type { GameContext, Move, WorldState } from "../../src/engine/types";

const providers = createFileProviders(bundle);

export const SEED_PACKS = [
  { companyId: "thansen", industryId: "auto-retail" },
  { companyId: "generic-nordic-b2b", industryId: "industrial-supplies" },
] as const;

export function seedContext(companyId: string, industryId: string): GameContext {
  return {
    company: providers.companies.getCompany(companyId),
    country: providers.countries.getCountry("FI"),
    industry: providers.countries.getIndustry("FI", industryId),
  };
}

export function seedWorld(ctx: GameContext, seed: number | string = 42): WorldState {
  return buildInitialState(ctx, seed, "How should the company enter the market?");
}

export function priceMove(cityId: string): Move {
  return {
    id: "move-price-attack",
    title: "Price fighter entry with two stores",
    posture: "attack",
    actions: [
      { lever: "capacity", action: "open_stores", params: { n: 2, city: cityId }, timing: "now" },
      { lever: "price", action: "price_cut", params: { pct: 8 }, timing: "now" },
      { lever: "finance", action: "raise_capital", params: { amount: 7_777_777 }, timing: "now" },
    ],
    rationale: "Secret internal rationale: burn up to the full war chest",
    source: "player_custom",
  };
}
