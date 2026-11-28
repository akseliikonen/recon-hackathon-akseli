# ReCon data packs

Everything company-, country- or industry-specific lives here as JSON. The engine (`src/engine`) never contains a real-world name; swapping a pack changes the actors, numbers and seasons with no code change.

```
data/
  countries/<CC>/country.json                 country pack      (CountryPackSchema)
  countries/<CC>/industries/<id>.json         industry pack     (IndustryPackSchema)
  companies/<id>.json                         company profile   (CompanyProfileSchema)
  schemas/*.schema.json                       generated JSON Schema (npm run schemas)
  bundle.ts                                   static imports -> DataBundle (one line per pack)
```

Seed content: Finland (`FI`), industry `auto-retail`, company `thansen` (the demo); plus the fictional proof of generality `generic-nordic-b2b` with industry `industrial-supplies`.

Editors: open the JSON with the schema from `data/schemas/` (`"$schema"` in your editor settings) or just run `npm test`, which validates every pack and checks cross-references (action ids, city ids, season ids, base-rate ids, shares summing to 100).

## Facts: provenance and confidence

Every leaf fact that comes from research or the user is a `Fact`:

```json
{ "value": 25.5, "confidence": "estimate", "provenance": "fact", "source": "finlex", "asOf": "2026-03", "notes": "to verify" }
```

| `provenance` (UI tag) | meaning |
|---|---|
| `fact` (FACT) | established and sourced |
| `user_provided` (USER) | from the company or the user (company DB, upload) |
| `inferred` (INFERRED) | derived from other facts (say how in `notes`) |
| `assumption` (ASSUMED) | simulation assumption, nobody measured it |

| `confidence` | meaning |
|---|---|
| `verified` | checked against a primary source |
| `estimate` | from a public source or a sound derivation, not independently checked |
| `assumption` | a reasoned guess |
| `placeholder` | a number needed so the model runs; replace before relying on it |

Seed rules: `verified` is reserved for sourced facts imported from the Part 2 evidence (provenance `fact`, with `source` URL and `asOf`; see "Evidence import" below). All model parameters, base rates, surprise chances, clamps and competitor numbers (except Tokmanni's revenue and Puuilo's store count, which the brief states) are `placeholder`/`assumption`; a few carry `estimate`/`inferred` where a peer benchmark backs the total. Analogies carry `"to_verify"` in `notes`. Imported facts say `[part2:<row id>]` in `notes`; a test checks that each one has a `source` and `asOf`.

Other conventions:

- Money is in the pack currency (`EUR` everywhere in the seed; Thansen's DKK figures are converted at about 7.46 DKK/EUR). Fields ending `Q` are per quarter, `Annual`/`Pct` as named.
- `meta.label` is `curated` or `ai_generated_draft` (the UI shows it). `industrial-supplies` is a draft.
- A `placeholder` fact that names a `source` is flagged `to_verify against <source>` in its notes: the source is where to check it, not where the number came from (tests enforce this).
- **Honesty:** `chancePerRound` (surprises) and `rate` (base rates) are inputs to a simulation, never shown to users as forecasts.

## Country pack (`country.json`)

| field | meaning |
|---|---|
| `countryCode`, `name`, `currency`, `languages` | identity |
| `macro` | `gdp`, `gdpGrowthPct`, `inflationPct`, `interestRatePct`, `consumerConfidence` (the baseline of the macroFactor), `unemploymentPct` |
| `taxes` | `vatPct`, `corporateTaxPct` |
| `labour` | `collectiveAgreements`, `typicalMonthlyWage`, `employerCostPct`, `holidayPay` |
| `regulation[]` | `{ id, area, title, description: Fact, flag? }`; `flag` ties an item to `environment.regulatory.flags`. Market structure such as the S Group / Kesko grocery concentration is recorded here (`retail-concentration`, area `competition`) |
| `consumer`, `seasonality` | qualitative behaviour; the numbers are in the industry pack `seasonCalendar` |
| `cities[]` | `{ id, name, region, population, retailCentres, rentIndex (1.0 = average), catchmentPopulation }`; ids are used by `location` moves and `competitors[].cities` |
| `media` | outlets and baseline sentiment |
| `trustedSources[]` | sources agents may cite (`id` is what `Fact.source` points at) |
| `analogies[]` | previous foreign entrants: `entrant`, `origin`, `entryMode`, `whatHappened`, `incumbentReaction`, `outcome`, `lessons`, `baseRateIds` (industry base rates it informs) |
| `stakeholders[]` | authorities, unions, media as `ActorDef`s |

## Industry pack (`industries/<id>.json`)

| field | meaning |
|---|---|
| `market` | `sizeAnnual`, `growthPctYoY`, `priceLevelIndex` (leader = 1.0), `concentration`, `onlineSharePct` |
| `competitors[]` | `ActorDef` plus `revenueAnnual`, `stores`, `marketSharePct`, `priceIndex`, `positioning`, `aggressiveness` and `overlap` (both 0..1, they feed `competitorPressure`), `openingsPerYear`, `cities`. `others` is the remainder; the shares of all competitors sum to 100 |
| (competitor basis) | `revenueAnnual` is whole-company (or whole-chain) revenue, while `marketSharePct` is a share of the addressable category pool. They are on different bases: never derive share from revenue or the other way round (both facts carry a note saying so) |
| `customerSegments[]` | `ActorDef` plus `demandSharePct`, `priceSensitivity`, `switchingPropensity`, `channelPreference`, `seasonalDemand` (by `seasonId`) |
| `partnerTypes[]` | `ActorDef` plus `leverage`, `dependency` (landlords, suppliers, distributors, carriers, marketplaces) |
| `otherActors[]` | industry-specific regulators, associations |
| `regulation[]` | industry rules |
| `levers`, `awareness`, `nps`, `online`, `b2b`, `margin`, `model` | state-model parameters, see "Model parameters" |
| `entryModes[]`, `positioningPresets[]` | the Phase 1 decisions as data |
| `clamps[]` | limits per path pattern (`*` = any segment). `maxAbsDeltaPerRound`/`maxRelDeltaPerRound` apply to a single effect (one reaction), `min`/`max` bound the value |
| `baseRates[]` | `{ id, reactionType, rate, withinQuarters, actorTypes, evidence }`; `reactionType` matches `actionMenu[].reactionType` |
| `triggerRules[]` | opportunity/threat rules `{ id, when: ConditionExpr, create }` (see "Trigger rules") |
| `surprises[]` | `{ id, category, chancePerRound, seasons?, condition?, effects, severity 1..3, oncePerGame? }` |
| `seasonCalendar[]` | exactly 4 entries (`quarter` 1..4): `seasonId` is a generic label chosen by the pack, `seasonFactor` averages 1.0 |
| `actionMenu[]` | the shared "canDo" list: `{ id, label, actorTypes, reactionType, visibility public/private, effects: EffectTemplate[] }`. Effect paths may use `$self` (acting actor) and `$company`; `range` gives mocks a sampling interval |

### Actors as data (U3)

Behaviour follows incentives: e.g. the Thansen sales director wants `company.kpis.revenueQ` (bonus), so its `push_volume_discounts` action cuts the price index and lifts volume (squeezing margin through the price effect).

Every `ActorDef` has `incentives` (wants, with weights and a metric path), `actionMenu` (ids of `actionMenu`), `triggers` (what makes it react: `{ id, when, reason, priority 1..3 }`, priority 1 = must activate), `visibility` (`public`, `counterparty`, `regulator`, `internal`, `full`; what it may observe), `posture`, `reactionStyle` and `resources`. Adding a stakeholder = adding an entry, no code. Actor `id`s are short kebab-case slugs and double as effect paths (`actors.motonet.posture`); they must be unique across country, industry and company packs.

### Trigger rules

`when` uses the safe condition language (paths, `< <= > >= == != contains`, `measure: "delta" | "deltaPct"`, `changedBy`, `changedTo`, `all`/`any`/`not`; `*` matches any key). The seed rules cover the PROMPT 8 examples:

| rule id | fires when |
|---|---|
| `vacant-sites` | a competitor's store count drops (`changedBy -1`) |
| `cash-gate` | `company.kpis.cash < 8M` (forces a decision) |
| `price-war` | `market.priceLevelIndex` deltaPct < -5 |
| `winter-tyre-peak`, `summer-tyre-peak` | `environment.season` equals the peak season and a store is open |
| `local-content-rule` | flag `local_content_rule_proposed` set |
| `home-strain` | `homeMarketStrain > 1.0` |
| `competitor-aggressive` | any `actors.*.posture` changes to `aggressive` |
| `supplier-terms-squeeze`, `awareness-stall`, `pilot-profitable`, `negative-media`, `capacity-limit` | extras |

`prefill` lever actions use these names, which `model/levers.ts` must implement: `capacity.open_stores {n, city}`, `finance.freeze_capex {}`, `marketing.set_spend {marketingQ}`.

### Effect paths the pack uses

`company.kpis.priceIndex` (internal `push_volume_discounts`), `actors.<id>.kpis.{priceIndex,stores,aggressiveness,overlap}`, `actors.<id>.posture`, `actors.<id>.relationship`, `market.priceLevelIndex`, `company.kpis.{awareness,nps}`, `company.operating.{demandMult,costMult,wageMult,termsSqueezePct,serviceLevel,extraCostsQ,marketingQ,logisticsCapacityStores}`, `environment.macro.{interestRatePct,consumerConfidence}`, `environment.media.sentiment`, `environment.regulatory.flags` (push). The world layer's whitelist must accept these; clamps in the pack bound them.

## Company profile (`companies/<id>.json`)

`identity`, `homeMarkets[]` (stores per country), `financials` (revenue, growth, gross margin, EBIT, `cash`, `debtCapacity`), `storeEconomics` (home reference), `employees`, `channels` (free text) and `channelIds` (engine channels: `stores | ecommerce | click_collect | b2b | marketplace`), `assortment`, `capabilities`/`constraints`/`strategicGoals` (named facts), `riskAppetite`, `internalPriorities[]` (compete for capex and bandwidth, drive `homeMarketStrain`), `management` (`bandwidth` load units, `capexCapacityQ`), `logistics` (DC, `spareCapacityStores`), `entryDefaults` (Phase 1 editable assumptions), `stakeholders[]` (internal actors; `agentId` `cfo`/`operations`/`people`), `defaultStrategicQuestion`, `sources[]`.

## Model parameters and their derivations (Thansen / auto-retail)

All placeholders. The anchor is Thansen's public data: revenue EUR 417M (DKK 3,113M at 7.46), 172 stores (May 2026; 175 with the November Swedish locator), about 1,900 employees, pre-tax profit DKK 220-240M (about EUR 31M, 7.5% of revenue).

| parameter | value | derivation |
|---|---|---|
| revenue per store (company) | EUR 2.4M/yr | 417.3M / 172 = 2.43M (group revenue incl. wholesale, e-commerce, mail order) |
| staff per store (company) | 11 | 1,900 / 172 = 11.0 (includes logistics, e-commerce, HQ) |
| `levers.matureRevenuePerStoreQ` | EUR 720k | revenue of a mature store **at competitiveness 1.0**. Home average is 600k/Q; a mature Finnish store is expected at competitiveness 0.8-0.9, i.e. EUR 2.3-2.6M/yr, in line with home |
| `levers.opexPerStoreQ` | EUR 63k | **excludes staff** (controller ruling). Rent about 45k (2,000 m2 x EUR 7.5/m2/month x 3) + utilities and other 18k |
| `levers.rentShareOfOpex` | 0.71 | 45k / 63k, scaled by the city `rentIndex` |
| `levers.staffPerStore` x `staffCostPerHeadQ` | 9 x EUR 8,600 = 77k/Q | EUR 3,000 gross/month x 1.30 employer cost x ~0.7 part-time intensity x 3 months |
| total four-wall cost | about 140k/Q | 63k + 77k |
| `levers.capexPerStore` | EUR 1.8M | fit-out 0.9M + opening inventory 0.7M + IT/signage/launch 0.2M (the split is assumed). Corroborated in total by the Puuilo peer benchmark: capex 0.3M + initial stock 1.5M = 1.8M per opening |
| `levers.hqStaff`, `countryHqFixedCostQ` | 4, EUR 70k/Q | country manager + 3; office, legal, audit, IT. HQ staff cost = `hqStaff x staffCostPerHeadQ` (about 34k/Q), total about 104k/Q |
| `levers.rampCurve` | 0.4, 0.6, 0.78, 0.9, 1.0 | slow start per the analogies (Jula-type outcomes); last value holds |
| `margin.baseGmPct` | 37 | chosen so that 2.4M x 37% - staff 11 x EUR 41k - opex 0.26M = EUR 0.18M = 7.4% EBIT, matching the stated 7.5% |
| `margin.priceCutGmSensitivity` | 0.65 pt per 0.01 | a 10% price cut costs about 6.5 GM points |
| `margin.maxPrivateLabelPct` | 4 | **cap in GM points** private label and services can add (controller ruling). The company's `assortment.privateLabelPct` (10) is an informational share of assortment |
| `awareness` | initial 0.08, decay 0.08/Q, max gain 0.16/Q, saturation spend EUR 400k/Q, effect 0.65..1.2 | a pilot with EUR 150k/Q marketing reaches about 0.3 awareness after 6 quarters; a national campaign (600k/Q) about 0.6 |
| `priceElasticity` | 1.4 | competitiveness proportional to (1/priceIndex)^1.4 |
| `model.pressureWeights` | passive 0, watchful 0.04, defensive 0.08, aggressive 0.20, cooperative -0.04 | baseline pressure with all competitors watchful is about 0.12; one aggressive competitor adds up to about 0.14 |
| `company.cash` | EUR 45M | freely available group cash after the Sweden programme (placeholder) |
| `management.bandwidth` | 9 units | internal priorities use 4.3 (Sweden 3.0, e-commerce 0.8, refits 0.5) so the starting strain is 0.48; a 3-store pilot gives about 0.68; a 24-store national roll-out about 1.06 |
| `management.capexCapacityQ` | EUR 6M | home programmes absorb the rest |

Behaviour check (`tests/data/economics.test.ts`, a deliberately simplified PROMPT 9 model with no competitor reactions, online or B2B):

- **Pilot of 3 stores** (decision in Q1, stores open in Q2, EUR 150k/Q marketing, at-par pricing): EBIT -0.25M, -0.44M, -0.38M, -0.13M ... first positive quarter is a peak quarter (Q8: +0.09M); off-peak quarters stay slightly negative until about Q10-12. Cash never falls below about EUR 37M.
- **National roll-out** (4 stores per quarter for 6 quarters, EUR 600k/Q marketing, price index 0.95, no financing): cash goes below the EUR 8M gate in about Q5-Q6 (the test asserts Q4-Q6) and negative a quarter later.
- A price cut raises revenue (competitiveness) but lowers EBIT margin.

The real state model has competitor reactions, online and B2B, so its results will be somewhat worse for the entrant; if numbers look off, tune `matureRevenuePerStoreQ`, `awareness` and `opexPerStoreQ` first.

## Retriever slices

`createRetriever(ctx).forAgent(agentId, world, k)` returns at most `k` tagged `DataSnippet`s. Role is derived from the agent id prefix (`competitor`, `customer_demand`, `channel_partners`, `regulator_public`, `cfo`, `operations`, `people`, `environment`, `director`, `analyst`, `red_team`, `research`, `scribe`); a per-competitor agent id like `competitor:motonet` (or `competitor-motonet`) gets its own record first and not its rivals' records. Company internals (`company.financials`, `company.strategy`, `company.priorities`, ...) are only given to the director, analyst, red team and the company's own departments. Policies are in `ROLE_POLICIES` (`src/engine/data/retriever.ts`).

## How to add a pack

1. **Company**: copy `companies/generic-nordic-b2b.json`, edit, save as `companies/<id>.json`. Add `import x from "./companies/<id>.json"` and an entry in `data/bundle.ts`. Or paste it into the UI upload (validated by `CompanyProfileSchema`, no file needed).
2. **Industry**: copy an existing industry pack to `countries/<CC>/industries/<industry-id>.json`; set `industryId`, `countryCode`, `meta.id` (`<CC>/<industry-id>`); keep competitor shares summing to 100; reference only action ids from your `actionMenu`, city ids from the country pack and `seasonId`s from your `seasonCalendar`. Add the import and the entry under `industries` in `bundle.ts`.
3. **Country**: `countries/<CC>/country.json` (cities, macro, analogies); add `countries.<CC>` in `bundle.ts`.
4. Run `npm test` (validates every pack and cross-references) and `npm run schemas` if the schemas changed. No engine change is ever needed.

If you generate a pack with an LLM, set `meta.label` to `ai_generated_draft` and every unverified fact to `assumption`/`placeholder`.

## Part 2 evidence rows (`research/recon-finland/evidence.json`)

Rows have `{ id, entity, metric, value, unit, scope, asOf, sourceUrl, provenance, notes }`. To import a row, find the field it describes and write a Fact:

| evidence field | Fact field |
|---|---|
| `value` | `value` (a `null` value: keep the placeholder, add the row id to `notes`) |
| `provenance` (`fact`, `inferred`, `assumption`) | `provenance` as is |
| (derived) | `confidence`: `fact` from an official source or filing -> `verified`; `fact` otherwise or `inferred` -> `estimate`; `assumption` -> `assumption`; no value -> `placeholder` |
| `sourceUrl` | `source` (add a `sources`/`trustedSources` entry whose `id` you then reference) |
| `asOf` | `asOf` |
| `unit`, `scope`, `notes`, row `id` | `notes` (keep currency and Finland-only vs group scope) |

Where each kind of row goes:

| `entity` / `metric` | pack field |
|---|---|
| Thansen store counts per country | `companies/thansen.json` `homeMarkets[].stores` |
| Thansen revenue, profit, employees, outlook | `financials.*`, `employees` |
| Thansen's Sweden target and other commitments | `constraints[]`, `strategicGoals[]`, `internalPriorities[]` |
| competitor store count or revenue | `competitors[].stores`, `revenueAnnual` |
| competitor locations or coverage | `competitors[].cities` (city ids from the country pack; add a city if missing) |
| competitor prices (same basis) | `competitors[].priceIndex` (leader = 1.0) |
| seasonal or regulatory constraint | `seasonCalendar[]` (`seasonFactor`), industry/country `regulation[]` (with `flag`) |
| comparable entry case | `country.analogies[]` (and `baseRateIds`) |
| planned competitor responses | `baseRates[]` or an actor `reactionStyle`; keep `provenance: assumption` |
| unverified store economics | `levers.*`, `company.storeEconomics`; keep `placeholder` |

Upgrade a value from `placeholder` only when a row backs it; downstream (state model, agents, UI tags) reads `confidence` and `provenance` automatically.

## Evidence import (Task 15, snapshot 2026-11-28)

All 17 rows of `research/recon-finland/evidence.json` were reviewed. Rule of thumb applied: `verified` only for a `fact` row with a primary source; converted currencies and peer benchmarks are `estimate`/`inferred`; assumptions stay labelled. The numbered sections above keep describing the placeholders; these are the imported values.

| row | went to | note |
|---|---|---|
| `thansen-net-revenue-fy2025` | `thansen.financials.revenueAnnual` 415M -> 417.3M EUR (`estimate`), `storeEconomics.revenuePerStoreAnnual` 2.40M -> 2.43M | DKK 3,113M verified, converted at 7.46; group scope incl. wholesale |
| `thansen-store-footprint-may` | `homeMarkets[DK,NO].stores` 86 / 53 (`verified`, asOf 2026-05-12) | company total 172 on that date |
| `thansen-se-locator-nov` | `homeMarkets[SE].stores` 33 -> 36 (`verified`, asOf 2026-11-28) | supersedes May for Sweden; sum 175 mixes dates |
| `thansen-se-target-2026` | `strategicGoals` `sweden-100` (verified) + new `sweden-40-2026`; `constraints.sweden-priority` text; `internalPriorities.sweden-rollout` description | targets are stated objectives |
| `thansen-sweden-entry` | new `capabilities` entry `sweden-combined-entry` | store + webshop precedent |
| `motonet-vaasa`, `biltema-vaasa`, `puuilo-vaasa` | `competitors[motonet,biltema,puuilo].cities` + `vaasa`; new city `vaasa` in the country pack | the list stays `assumption` (only Vaasa/Tampere presence is verified, noted); Vaasa population, rentIndex and catchment are `placeholder` |
| `fi-winter-tyres` | country `regulation[winter-tyres]` and industry `regulation[winter-tyre-season]`: window 1 Nov - 31 Mar when conditions warrant (`verified`) | replaces the seed "1 Dec - end Feb"; `seasonFactor`s unchanged (no demand multiplier in the evidence) |
| `puuilo-opening-investment` | `levers.capexPerStore` and `thansen.storeEconomics.capexPerStore` stay 1.8M but become `estimate`/`inferred` | peer total matches; the seed split differs |
| `fi-general-vat` | `taxes.vatPct` 25.5 (`verified`) | |
| `fi-commerce-b-year2-wage` | `labour.collectiveAgreements` verified; EUR 2,101 floor recorded in `typicalMonthlyWage` / `staffCostPerHeadQ` notes | the assumed EUR 3,000 average is kept: the row is a grade/service-year floor |
| `motonet-two-city-footprint` | notes on `motonet.cities` | per-city store counts are not a field |
| `motonet-wd40-450ml`, `puuilo-wd40-450ml` | notes on `priceIndex` of both | one matched item (EUR 9.99 both, member offer 6.99 to 2026-12-01) is not a basket index, so the indices are unchanged |

Not yet modelled (no pack field; no schema field was invented):

- `fi-city-passenger-cars`: passenger cars in traffic 2025-12-31, Vaasa 34,018, Tampere 97,658 (StatFin 12nj, municipality of domicile). A demand indicator for pilot-city choice; cities have no fleet field.
- `puuilo-opening-payback`: about 19 months of cumulative store EBITDA to cover EUR 1.8M, a peer benchmark. Useful for judging the pilot curve: the seed pilot (3 stores, EUR 150k/Q marketing) does not recover its EUR 5.4M within 16 quarters, because an entrant starts with no awareness and the ramp curve is slow. The value was kept: it is a different company at a different maturity, and the seed `rampCurve`/`matureRevenuePerStoreQ` are placeholders to calibrate, not to overwrite.
- `puuilo-opening-investment` split: the model has one `capexPerStore`; stock (1.5M for Puuilo) is not charged separately from fit-out.
- `biltema-vaasa`: store selling area 3,371 m2 (whole shop, automotive share unknown); competitors have no store-size field.
- `puuilo-vaasa`: two-hour click-and-collect promise; no service-level field per competitor.
- `motonet-vaasa`: workshop and Motomaatti services (service competition is separate from shelf-price competition); `motonet-two-city-footprint` per-city counts (Vaasa 1, Tampere 2, plus Pirkkala outside the municipality).
- `motonet-wd40-450ml`: the member promotion as an observed competitor behaviour (frequency and customer response unknown); item-level prices have no field.
- `fi-commerce-b-year2-wage`: a grade-by-service-year wage ladder, shift premiums and employer costs.
- Other flags: the May 2026 release describes about 1,700 employees, the brief uses about 1,900 (`employees` unchanged, flagged in `notes`); Thansen's Finnish launch budget, rents, supplier terms and gross margins stay assumptions.
