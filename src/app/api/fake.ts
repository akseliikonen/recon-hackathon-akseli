// Hand-built fake implementation of ReconApi. Fictional company and market, no network.
// A later task replaces this with the real client (HTTP → in-browser router fallback);
// the screens only depend on the `ReconApi` interface.
import type { CompanyProfile, GameContext, GameContextRef } from "../../engine/types";
import { countFacts } from "../lib/facts";
import { delay } from "./fake/helpers";
import { fakeCompany, fakeCountry, fakeIndustry } from "./fake/packs";
import { fakeChooseWorld, fakeParseMove, fakeReport, fakeRunRound, fakeSuggestMoves } from "./fake/round";
import { buildBriefing, buildEntryOptions, buildRootTree, buildWorldState0, previewEntry } from "./fake/world";
import { ApiError, type Catalog, type CatalogCompany, type ReconApi } from "./types";

/** A second, smaller fictional company so the Start screen has a real choice. */
function deriveSecondCompany(): CompanyProfile {
  const c = structuredClone(fakeCompany);
  c.meta = { ...c.meta, id: "harrow-cycle", version: "0.1.0", label: "ai_generated_draft", updatedAt: "2026-11-26", title: "Harrow Cycle & Trail" };
  c.identity.name = "Harrow Cycle & Trail";
  c.identity.description.value = "Bike and outdoor specialist with 41 stores; drafted from public filings, not reviewed by the company.";
  c.homeMarkets = [{ countryCode: "XC", name: "Calder", stores: { ...c.homeMarkets[0].stores, value: 41 } }];
  const scale = 0.28;
  c.financials.revenueAnnual.value = Math.round(c.financials.revenueAnnual.value * scale);
  c.financials.ebitAnnual.value = Math.round(c.financials.ebitAnnual.value * scale);
  c.financials.cash.value = Math.round(c.financials.cash.value * scale);
  c.financials.debtCapacity.value = Math.round(c.financials.debtCapacity.value * scale);
  c.entryDefaults.entryBudget.value = 6_000_000;
  c.employees.value = 560;
  c.defaultStrategicQuestion = "Should Harrow Cycle & Trail enter Vesterra with stores or online first?";
  // An AI draft carries no verified facts: everything is at best an estimate.
  const demote = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(demote);
    if (typeof node !== "object" || node === null) return;
    const o = node as Record<string, unknown>;
    if ("confidence" in o && "provenance" in o) {
      if (o.confidence === "verified") o.confidence = "estimate";
      if (o.provenance === "user_provided") o.provenance = "inferred";
      o.source = "Public filings (AI draft)";
      return;
    }
    Object.values(o).forEach(demote);
  };
  demote(c);
  return c;
}

const COMPANIES: CompanyProfile[] = [fakeCompany, deriveSecondCompany()];

function resolve(ref: GameContextRef): GameContext {
  if (ref.companyJson !== undefined) {
    throw new ApiError("Uploading a company JSON is not available in the fake API.", 400);
  }
  const company = COMPANIES.find((c) => c.meta.id === ref.companyId);
  if (!company) throw new ApiError(`Unknown company "${ref.companyId}"`, 404);
  if (ref.countryCode !== fakeCountry.countryCode) throw new ApiError(`Unknown country "${ref.countryCode}"`, 404);
  if (ref.industryId !== fakeIndustry.industryId) throw new ApiError(`Unknown industry pack "${ref.industryId}"`, 404);
  return { company, country: fakeCountry, industry: fakeIndustry };
}

function companyEntry(c: CompanyProfile): CatalogCompany {
  const stores = c.homeMarkets.reduce((sum, m) => sum + m.stores.value, 0);
  return {
    id: c.meta.id,
    name: c.identity.name,
    label: c.meta.label,
    version: c.meta.version,
    updatedAt: c.meta.updatedAt,
    description: c.identity.description.value,
    confidence: countFacts(c).confidence,
    homeCountry: c.homeMarkets[0]?.name,
    summary: `${stores} stores · ${c.homeMarkets.length} home market${c.homeMarkets.length === 1 ? "" : "s"}`,
    defaultStrategicQuestion: c.defaultStrategicQuestion,
  };
}

export function createFakeApi(latencyMs = 220): ReconApi {
  const wrap = async <T>(fn: () => T, ms = latencyMs): Promise<T> => {
    await delay(null, ms);
    try {
      return structuredClone(fn());
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(err instanceof Error ? err.message : String(err), 500);
    }
  };

  return {
    catalog: () =>
      wrap<Catalog>(() => ({
        companies: COMPANIES.map(companyEntry),
        countries: [
          {
            id: fakeCountry.meta.id,
            countryCode: fakeCountry.countryCode,
            name: fakeCountry.name,
            label: fakeCountry.meta.label,
            version: fakeCountry.meta.version,
            updatedAt: fakeCountry.meta.updatedAt,
            description: `${fakeCountry.cities.length} cities · ${fakeCountry.analogies.length} earlier entrants · ${fakeCountry.regulation.length} regulation items`,
            currency: fakeCountry.currency,
            confidence: countFacts(fakeCountry).confidence,
            industries: [
              {
                id: fakeIndustry.meta.id,
                industryId: fakeIndustry.industryId,
                name: fakeIndustry.name,
                label: fakeIndustry.meta.label,
                version: fakeIndustry.meta.version,
                updatedAt: fakeIndustry.meta.updatedAt,
                description: `${fakeIndustry.competitors.length} competitors · ${fakeIndustry.customerSegments.length} customer segments · ${fakeIndustry.baseRates.length} base rates`,
                confidence: countFacts(fakeIndustry).confidence,
              },
            ],
          },
        ],
      })),

    newGame: (req) =>
      wrap(() => {
        const context = resolve(req.context);
        const seed = req.seed ?? 42;
        const question = req.strategicQuestion?.trim() || context.company.defaultStrategicQuestion || `How should ${context.company.identity.name} enter ${context.country.name}?`;
        const gameId = `g-${String(seed)}-${context.company.meta.id.slice(0, 4)}-${context.country.countryCode.toLowerCase()}`;
        const state = buildWorldState0(context, gameId, seed, question);
        return { tree: buildRootTree(state), briefing: buildBriefing(context), context };
      }, latencyMs * 2),

    entryOptions: (req) => wrap(() => buildEntryOptions(resolve(req.context))),

    // TODO(wire to the engine state model): see EntryPreview in types.ts.
    entryPreview: (req) => wrap(() => previewEntry(req.state, req.move, resolve(req.context)), 90),

    parseMove: (req) => wrap(() => fakeParseMove(req.text)),

    suggestMoves: (req) => wrap(() => fakeSuggestMoves(req.state, resolve(req.context))),

    runRound: (req) => wrap(() => fakeRunRound(req.node, req.move, resolve(req.context)), latencyMs * 3),

    moreFutures: (req) =>
      wrap(() => {
        const n = typeof req.resampleSeed === "number" ? req.resampleSeed : 1;
        return fakeRunRound(req.node, req.move, resolve(req.context), Math.max(1, n % 5));
      }, latencyMs * 2),

    chooseWorld: (req) => wrap(() => fakeChooseWorld(req.tree, req.nodeId, req.move, req.worlds, req.worldId, resolve(req.context))),

    report: (req) => wrap(() => fakeReport(req.tree, req.pathLeafIds)),
  };
}
