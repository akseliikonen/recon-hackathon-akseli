// Shared fictional test fixtures (no real-world names). Later tasks reuse these.
import type { GameContext } from "../../src/engine/types";
import { testCompany } from "./company";
import { testCountry } from "./country";
import { testIndustry } from "./industry";

export { fact, actorBase } from "./fact";
export { testCompany } from "./company";
export { testCountry } from "./country";
export { testIndustry } from "./industry";
export * from "./world";

/** Fresh deep copy of the fixture context (safe to mutate in a test). */
export function testContext(): GameContext {
  return structuredClone({ company: testCompany, country: testCountry, industry: testIndustry });
}
