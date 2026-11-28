# BUILD PROMPT — ReCon "Market Entry War Game" (hackathon prototype)

You are an autonomous senior full-stack engineer working alone in this repository for the next 2–3 hours. Nobody will answer questions while you work. Make reasonable decisions, write them down in `DECISIONS.md`, and keep going. Your job is to build a working prototype web app that we will demo on Sunday at 15:00 in the Atenos challenge of the Aaltoes Prompt Strategy Hackathon.

Read this whole prompt before you write any code. Then follow the milestones in order (section 14). **The backend (engine, algorithms, agent team, world state) is the top priority.** The frontend comes after it, but it must look deliberately designed, not like a generic AI-generated dashboard.

---

## 0. Working rules (read first, follow always)

1. **Work in milestones (section 14). After every milestone:** the repo must build, the tests must pass, then `git add -A && git commit -m "M<n>: <summary>" && git push` to the branch `sim-prototype` (create it from `main` if it doesn't exist). Pushing often matters: teammates watch the live preview deploy, and if your session stops (usage limits), the work must not be lost. (If your environment cannot push, just commit; the human will create the PR.)
2. **Keep `PROGRESS.md` at the repo root up to date.** List the milestones with `[x]`/`[ ]`, what is done, what is next, and known problems. **If you are restarted with the instruction "continue", read `PROGRESS.md` and `DECISIONS.md` first, then continue from the first unchecked milestone.** When everything is done, write the line `STATUS: DONE` at the top of `PROGRESS.md`.
3. **Use tokens efficiently.** Don't rewrite whole files to change a few lines. Don't print large files to the console. Don't run unnecessary loops. Prefer small focused files.
4. **No network access is required at runtime for development.** Everything must work in `LLM_MODE=mock` (deterministic fake agents) without API keys. The live LLM mode (OpenRouter) is used only when the env var `OPENROUTER_API_KEY` exists.
5. **Never commit secrets.** Use `.dev.vars` (gitignored) and `.env.example`.
6. If something is ambiguous, pick the simplest option that keeps the architecture described here intact, and record it in `DECISIONS.md`.
7. The UI and all text the user sees are in **English** (the judges are international). Code comments are in English.
8. **Running out of tokens / usage limit (IMPORTANT).** Your session may be cut off at any moment without warning. You will not get a chance to "wrap up", so **always be in a resumable state**:
   - **Checkpoint often:** commit + push not only after each milestone but also after every meaningful sub-step (roughly every 20–30 minutes of work, or after each finished module). Never leave more than ~30 minutes of work uncommitted. If a sub-step is half done, commit it anyway (the build must still pass; put unfinished code behind a flag or a TODO stub instead of breaking the build).
   - **Keep a `## HANDOFF` section at the top of `PROGRESS.md` that is ALWAYS current**, updated in the same commit as the code:
     ```
     ## HANDOFF (last updated: <time>, last commit: <short hash or message>)
     Done & working: <bullets>
     In progress (partially done): <what, which files, what's missing>
     Not started yet: <remaining milestones/sub-steps, in priority order>
     Known bugs / shortcuts taken: <bullets>
     How to verify current state: <commands, e.g. npm test, npm run sim -- --rounds 3>
     Exact next step to resume: <one concrete instruction>
     ```
   - If you notice that you are close to a limit (e.g. warnings, long context), **stop starting new features**: finish the current sub-step, make the build green, update HANDOFF, commit and push.
   - The goal: **whatever was built so far is saved, works, and the HANDOFF says exactly what is missing**, so that a new session (you or another AI) can continue with "Read PROGRESS.md and continue".

---

## 1. What we are building (product in one paragraph)

A web app where a company's leadership team (5–8 people) **"plays" a market-entry strategy like a war game before committing to it.** The input is a company (its own data) plus a target country (a preloaded country database). The team makes the first entry decisions, then **AI agents representing competitors, customers, partners, regulators, the company's own departments and the macro environment react, round by round** (1 round = 1 quarter). Each round produces **5 possible outcomes with probabilities.** The player picks one, the world state updates, new opportunities and threats appear, and the player decides the next move. They can go back to any earlier point and try a different branch. At the end the tool compares paths and produces a decision memo: **plans, contingencies, decision points, risks and signals to watch (tripwires).** The point is not to predict the future but to expose weaknesses, interactions and opportunities that would otherwise stay hidden.

**Demo case:** Thansen (Danish auto parts / tyres / bikes / outdoor retail chain, about €415M revenue, 172 stores in DK/NO/SE, not in Finland) **entering Finland**. The move is hypothetical. **But the tool must be company-agnostic:** nothing about Thansen, Finland or auto retail may be hard-coded into the engine. Everything specific comes from data files (section 5). Swapping in another company JSON (or another country/industry pack) must work with no code changes.

### The challenge framework we follow exactly (Atenos "Strategic Response Simulation")
1. **Choose a move**: the strategic action to test
2. **Actors react**: competitors, customers, regulators, partners (+ insiders) respond
3. **Update the world**: the reactions change the company's position
4. **Company responds**: the company considers its possible responses
5. **Next round**: second-order effects + surprise events; steps 2–5 repeat over several rounds
6. **Compare**: after the final round, compare alternatives and ways to strengthen each
**Outputs:** plans, contingencies, decision points, risks, signals to watch.
Use these step names visibly in the UI and in the code (e.g. `phase: "ACTORS_REACT"`).

---

## 2. Game flow (user journey)

### Phase 0: Briefing ("Entering <country>")
Before any decision, show a briefing screen built from the country DB + industry pack + company DB:
- Market at a glance: market size, growth, concentration, top competitors (with revenue, store count, positioning), price level, seasonality
- Regulation & operating basics: VAT, labour market / collective agreements (TES), permits, language requirements, consumer protection, anything flagged in the country DB
- Lessons from previous foreign entrants ("analogies"): who entered, how, what happened, what the incumbents did, and the base rates derived from that
- Company fit: the company's strengths and constraints vs the market (from the company DB)
- Data confidence: every fact shows its source and a confidence level (`verified | estimate | assumption | placeholder`)
The Briefing Agent (section 6) writes a short narrative summary. In mock mode it is a template.

### Phase 1: Entry setup (the first strategic decisions)
The player makes **only the key entry decisions**. Everything else gets a sensible default that is shown as an editable "assumption":
Key decisions (required, each with 3–5 preset options + a "custom" free-text field):
1. **Entry mode**: greenfield own stores / acquire a local chain / joint venture or partner / online-first then stores / franchise or shop-in-shop
2. **Initial footprint & locations**: pilot (1–3 stores) / regional cluster (e.g. 5 stores in one region) / national rollout; which cities (from the country DB city list)
3. **Positioning & pricing**: price fighter / at-par value / premium specialist (price index vs the market leader)
4. **Channel mix**: stores only / stores + e-commerce / e-commerce + click-and-collect / B2B (workshops) alongside
5. **Budget & pace**: capex envelope for year 1 + rollout speed
Defaults (editable assumptions, prefilled from the company DB + industry pack): supply chain (served from the nearest existing DC), brand (kept as is), staffing (local hires, collective agreement), marketing spend (% of revenue), assortment (home-market assortment, ~80% overlap), management (country manager hired locally).
Confirming the setup = the first move → round 1 starts.

### Phase 2: The endless round loop (Atenos steps 2–5)
Each round:
1. **Decision board** (step 4 "Company responds", or the entry move in round 1): shows the current world state, **new opportunities and threats** (generated from world-state changes, section 8), 3–5 suggested moves from the Strategy Analyst **across different postures** (attack / defend / adapt / wait / retreat), **"keep current plan / do nothing"**, and **a custom move** (free text → parsed into the Move schema → interpretation shown for confirmation → editable). The player can also edit a suggested move's parameters or combine two moves.
2. **Actors react** (step 2): the agent team runs in waves (section 7). The UI shows the waves animating (agents "lighting up", messages appearing).
3. **Outcomes**: exactly 5 outcomes, probabilities summing to 100%, each with a title, narrative, the actor reactions involved, the effect on key KPIs (preview computed by the state model) and the rationale (evidence / analogy / assumption). Plus a **"Worst plausible"** button that selects (or generates, if none of the 5 qualifies) the worst-plausible outcome, a pre-mortem.
4. **Update the world** (step 3): the player picks an outcome → the state model applies its effects → a new world state node is added to the tree → the path probability is updated (product of the chosen outcomes' probabilities).
5. **Next round** (step 5): surprise roll (from the surprise list with probabilities + emergent surprises proposed by the Environment agent), second-order effects (actors react to the company's previous response), the Scribe compresses memory, a new decision board appears.
The loop is **endless** (default demo length 10 rounds = 2.5 years, but the player can continue). At any point the player can open the **decision tree**, jump to any earlier node and branch from it (the unchosen outcomes are stored as title + probability + effects and are computed in full only when selected).

### Phase 3: Compare & Outputs (Atenos step 6)
- Compare 2–4 paths (leaves of the tree) side by side: KPI trajectories, path probability, where each path "broke", how to strengthen each
- Generate the decision memo: **Plans** (the best path with its actions), **Contingencies** (the unchosen outcomes and the planned responses), **Decision points** (the tree's branching points), **Risks** (worst-plausible paths), **Signals to watch** = tripwires `{signal, source, threshold, frequency, which decision to revisit}`
- Export the memo as Markdown and JSON

---

## 3. Tech stack (fixed, don't change)

- **TypeScript everywhere.** Node 20+.
- **Frontend:** Vite + React + TypeScript. Styling: plain CSS modules or Tailwind (your choice, but follow the design spec in section 12). Animation: `framer-motion`. Charts: lightweight (e.g. `recharts` or your own SVG). Fonts via `@fontsource/*` packages (self-hosted, no Google Fonts CDN).
- **Backend:** **Cloudflare Pages Functions** in `/functions/api/...` (deployed with the frontend on Cloudflare Pages). The functions import the engine from `/src/engine`.
- **Engine:** pure TypeScript in `/src/engine`, **no framework dependencies**, so it runs in Node (tests, CLI), in Cloudflare Functions and even in the browser.
- **Validation:** `zod` schemas for all data files and all LLM outputs.
- **Tests:** `vitest`.
- **LLM:** OpenRouter (OpenAI-compatible chat completions API, `https://openrouter.ai/api/v1/chat/completions`). Models configurable via env: `MODEL_FAST` (actor agents, scribe), `MODEL_SMART` (director, analyst, red team, report). Don't hard-code model IDs into the logic; put the defaults in one config file with a comment saying "verify on openrouter.ai/models".
- **Stateless API:** the client keeps the whole game (tree + node states) in memory + localStorage and sends the needed state with each request. The server doesn't need a database. (Optional later: Cloudflare KV for shareable games. Leave an interface for it but don't implement it.)
- **Local dev:** `npm run dev` (Vite + `wrangler pages dev` for the functions, or a Vite proxy to a small Node dev server that calls the same handlers; pick whichever is simpler and works reliably, and document it in the README). `npm run sim` = headless CLI simulation (section 13).

### Folder structure (target)
```
/src/engine/
  types.ts              # all core types (section 4)
  schemas.ts            # zod schemas for data + LLM outputs
  config.ts             # tunables, model defaults, limits
  data/                 # DataProvider interfaces + file-based implementation
  world/                # world state, effects, reducer, derived KPIs, triggers
  model/                # state model formulas (deterministic), levers, calibrator
  agents/               # agent definitions: role, prompt builder, output schema, mock impl
  orchestrator/         # director pipeline: round, waves, outcomes, branching
  opportunities/        # opportunity/threat engine
  report/               # compare + outputs/memo + tripwires
  llm/                  # LLM client interface, OpenRouter impl, mock impl, JSON repair
  research/             # ResearchProvider interface (mock + optional Firecrawl stub)
/functions/api/         # Cloudflare Pages Functions (thin handlers)
/src/app/               # React frontend
/data/countries/FI/country.json
/data/countries/FI/industries/auto-retail.json
/data/companies/thansen.json
/data/schemas/          # JSON Schema exports of the zod schemas (generated)
/scripts/sim.ts         # headless CLI
/tests/
PROGRESS.md  DECISIONS.md  README.md  .env.example
```

---

## 4. Core domain model (implement in `types.ts` + `schemas.ts`)

### 4.1 WorldState (the "notice board", one per tree node)
The world state is **the single source of truth that every agent reads.** It must change whenever anything changes, and every change must be traceable.
```ts
WorldState {
  meta: { gameId, round, quarterLabel /* "Q1 2027" */, phase, seed }
  company: {
    kpis: { storesOpen, storesPipeline, revenueQ, grossMarginPct, ebitQ, cash, capexCommitted,
            marketSharePct, awareness /*0..1*/, priceIndex /*vs leader=1.0*/, staff,
            onlineRevenueQ, nps /*-100..100*/, homeMarketStrain /*0..1.5*/ }
    footprint: { city, stores, openedRound }[]
    strategy: { entryMode, positioning, channels[], activeMoves: Move[] }
    assumptions: Assumption[]      // editable defaults + agent-made assumptions, each with confidence
  }
  market: {
    sizeQ, growthPctYoY, priceLevelIndex, seasonFactor,
    shares: Record<actorId, number>  // incl. the company and "others"; sums to 100
  }
  actors: Record<actorId, ActorState>  // every external + internal actor
  environment: {
    macro: { consumerConfidence, interestRatePct, inflationPct, fxEURvsHome },
    regulatory: { flags: string[] },  // e.g. "local_content_rule_proposed"
    season: "winter_tyre" | "summer_tyre" | "normal",
    media: { sentiment /*-1..1*/, topStories: string[] }
  }
  opportunities: Opportunity[]       // currently open opportunities and threats
  tripwires: Tripwire[]
  eventLog: WorldEvent[]             // append-only; every change is an event
  memory: { summary: string, lastRounds: RoundDigest[] }  // written by the Scribe
}
ActorState { id, name, type, posture: "passive"|"watchful"|"defensive"|"aggressive"|"cooperative",
             resources: Record<string, number>, kpis: Record<string, number>, memo: string /* actor's private memory */,
             lastActions: ActorAction[] }
```
**Derived KPIs** (revenue, EBIT, share, strain, etc.) are always recomputed by the state model after effects are applied; they are never written directly by an LLM. (Season values come from the industry pack; the engine must not hard-code tyre seasons — treat them as generic season labels.)

### 4.2 Effects and events (how the world changes)
LLMs never edit numbers directly. They return **Effects**, which are validated and applied deterministically:
```ts
Effect { path: string /* whitelisted, e.g. "company.kpis.priceIndex", "actors.motonet.posture",
         "market.priceLevelIndex", "environment.regulatory.flags" */,
         op: "add" | "mul" | "set" | "push" | "remove",
         value: number | string, durationRounds?: number /* temporary effect */, reason: string }
WorldEvent { id, round, wave, source /* agentId | "player" | "surprise" | "model" */,
             type: "move" | "reaction" | "surprise" | "derived" | "opportunity" | "research",
             title, description, effects: Effect[], evidence: Evidence[], timestamp }
Evidence { kind: "data" | "analogy" | "assumption" | "research", ref: string /* data id or URL */, confidence }
```
- Effect paths are checked against a **whitelist** (`world/paths.ts`).
- Numeric effects are **clamped** using the limits in the industry pack (e.g. one reaction can move a competitor's price index by at most ±15% per round).
- Temporary effects (`durationRounds`) expire automatically.
- After effects are applied: recompute the derived KPIs → run the **trigger rules** (section 8) → generate new opportunities/threats → write `derived` events. **So every change propagates and can create new possibilities.**

### 4.3 Move (the decision language, the core of "any decision is possible")
The decision space is not a fixed list. Any strategic decision is expressed as a combination of **levers**:
```ts
Move { id, title, posture: "attack"|"defend"|"adapt"|"wait"|"retreat",
       actions: LeverAction[], rationale, source: "analyst" | "player_custom" | "player_edited" | "default" }
LeverAction { lever: LeverId, action: string, params: Record<string, number|string|string[]>, timing: "now"|"next_quarter"|"conditional", condition?: string }
LeverId = "capacity"     // stores +/-, DC/warehouse, staff
        | "location"     // cities/regions
        | "channel"      // e-commerce, click&collect, B2B, marketplaces
        | "price"        // price index change, promotions, price matching
        | "assortment"   // add/remove categories, private label, services (e.g. tyre fitting)
        | "marketing"    // spend, campaigns, brand awareness
        | "partnership"  // JV, supplier deal, landlord deal, acquisition (M&A)
        | "finance"      // raise capital, freeze capex, budget reallocation
        | "people"       // hiring, wages, training, country management
        | "operations"   // logistics, supply chain, service level
        | "timing"       // accelerate, delay, wait for signal
        | "exit"         // pause, close stores, withdraw region
        | "none"         // keep current plan
```
- Each lever has a **deterministic effect function** in `model/levers.ts` (e.g. `capacity.open_stores(n, city)` → capex, opex, staff, pipeline with an opening delay of 1 quarter, ramp-up curve). Lever parameters (costs, delays, elasticities) come from the industry pack + company DB.
- **Custom moves:** the Strategy Analyst parses free text into a `Move` (zod-validated). Parts it can't map → `LeverAction` with `lever: "operations"` or similar + an `Assumption` with low confidence, and a warning. The UI shows "I understood this as: …" for confirmation.
- **Feasibility check** (`model/feasibility.ts`): cash, capacity, management bandwidth (homeMarketStrain), regulatory flags. Infeasible moves are **not blocked**; they get warnings and the assumptions needed to proceed (e.g. "assumes €20M extra financing is secured, confidence low").

### 4.4 Outcome
```ts
Outcome { id, title, narrative, probability /*0..1*/, isWorstPlausible: boolean,
          reactions: ActorAction[] /* which actor did what */, effects: Effect[],
          kpiPreview: Partial<Kpis> /* computed by the state model, not by the LLM */,
          rationale: Evidence[], newOpportunityHints: string[] }
```

### 4.5 Tree
```ts
GameTree { nodes: Record<nodeId, Node>, rootId, currentId }
Node { id, parentId, round, state: WorldState /* full snapshot */, moveTaken?: Move,
       outcomes?: Outcome[] /* the 5 generated */, chosenOutcomeId?, pathProbability, createdAt }
```
Going back = set `currentId` to any node; choosing a different outcome or move creates a new child (a branch).

### 4.6 Opportunity, Tripwire, Assumption
```ts
Opportunity { id, kind: "opportunity"|"threat", title, description, triggeredBy: eventId[],
              suggestedLevers: LeverId[], expiresRound?, urgency: 1|2|3 }
Tripwire { id, signal, source, threshold, frequency, revisitDecision, status: "ok"|"warning"|"tripped" }
Assumption { id, text, value?, confidence: "verified"|"estimate"|"assumption"|"placeholder", owner /* agentId|player */ }
```

---

## 5. The two databases (build as if they already exist)

The final product has **two large databases** behind it. The team is building their real contents right now **in parallel with you**, so **build the interfaces + a schema + realistic seed data**, so the real data can simply be dropped in later.

### 5.1 Country database (preloaded per country, the same for all companies), layered
- **Country layer** `data/countries/<CC>/country.json`: macro (GDP, inflation, interest rate, consumer confidence), VAT and taxes, labour market (collective agreements, typical wages, holiday pay), regulation (permits, consumer protection, language law), consumer behaviour, seasonality, cities (population, retail centres, rent index), media landscape, trusted sources (e.g. Statistics Finland, PRH/YTJ, Kauppalehti, Hilma, Finlex), **previous foreign market entries (analogies)** with what happened and how the incumbents reacted.
- **Industry pack** `data/countries/<CC>/industries/<industry>.json`: market size and growth, competitors (id, name, revenue, store count, positioning, price index, typical reaction style, resources), customer segments, partner types (landlords, suppliers, distributors, logistics), industry-specific regulation, **lever parameters** (capex per store, opex per store, ramp-up curve, revenue per mature store, price elasticity, marketing → awareness curve), **clamps/limits**, **base rates** (e.g. `P(incumbent matches a price cut within 1 quarter) = 0.6`), **trigger rules** (section 8), **surprise list** with probabilities, **season calendar**.
- Packs are **versioned and labelled** `curated | ai_generated_draft`. An AI-generated draft pack is allowed (future feature: the Research agent builds a missing pack). Show the label in the UI.

### 5.2 Company database (entered by the company)
`data/companies/<id>.json`: identity, home markets, financials (revenue, margin, EBIT, cash, debt capacity), store economics (revenue per store, staff per store, capex per store), channels, assortment, capabilities and constraints, strategic goals, risk appetite, internal priorities that compete for resources (e.g. Thansen: the goal of 100 stores in Sweden), management bandwidth. Every field has `confidence` + `source`.

### 5.3 Interfaces
```ts
interface CountryDataProvider { getCountry(cc): CountryPack; getIndustry(cc, industryId): IndustryPack; listIndustries(cc): string[] }
interface CompanyDataProvider { getCompany(id): CompanyProfile; listCompanies(): string[] }
interface ResearchProvider { search(query): Promise<Evidence[]> }   // mock now; Firecrawl later
interface Retriever { forAgent(agentId, world, k): DataSnippet[] }  // gives each agent only the relevant slices
```
- Implement a **file-based provider** that loads the JSON files (bundled at build time for Cloudflare).
- Implement a simple **Retriever**: each agent gets only the data slices tagged for its role (e.g. the competitor agent gets its own competitor record + the market + relevant analogies; the CFO gets financials + cash). Keyword/tag based is enough; no vector DB.
- Also add an **"upload company JSON"** path in the UI (paste/drag a JSON validated by the zod schema) to show that the tool works for any company.
- Generate `data/schemas/*.json` (JSON Schema from zod via `zod-to-json-schema`) and write `data/README.md` explaining every field, so the team can fill in the real data.

### 5.4 Seed data to create (mark everything that's uncertain)
**Thansen** (`thansen.json`; these facts are from public sources, confidence `estimate` unless noted):
- Danish, HQ Middelfart, founded 1991, privately owned (founder and CEO Bent Jensen)
- Revenue 2025: DKK 3.1bn ≈ €415M (+14%); 2026 outlook: up to +15% growth, pre-tax profit DKK 220–240M
- ~1,900 employees; 172 stores: Denmark 86, Norway 53, Sweden 33; channels: stores, e-commerce, mail order
- Sells: car parts & accessories, tyres & wheels (significant share; own line fitting 1,800 tyres on wheels per day), scooters/mopeds, bicycles, phone accessories, outdoor gear. Customers mostly consumer motorists.
- Internal tension: target of 40 stores in Sweden by end of 2026, ~100 long term → competes for capital, management and logistics with any Finland entry (→ `homeMarketStrain`).
- Store economics (revenue/store, staff/store, capex/store, opex/store): derive plausible **placeholder** values from the totals and mark them `placeholder`.
**Finland country layer:** VAT 25.5% (general rate; mark `estimate`, to verify), retail market concentration (S Group and Kesko are dominant in grocery), cities (Helsinki region, Tampere, Turku, Oulu, Jyväskylä, Kuopio, Lahti; populations as `estimate`), strong seasonality from the legal winter/summer tyre change seasons, Finnish/Swedish language requirements, collective agreement for retail. Analogies (mark `assumption`/`to_verify`): foreign retail entries such as Lidl, Biltema, Clas Ohlson, Jula; describe the entry mode and the incumbent reaction qualitatively, with placeholder base rates.
**Industry pack `auto-retail` (Finland):** competitors **Motonet** (closest equivalent: car accessories, tyres, bikes, leisure), **Biltema** (Swedish, strong in Finland), **Puuilo** (Finnish discount variety retailer, ~54 stores, opening 7–10/yr), **Tokmanni** (revenue €1,728M in 2025, owns Dollarstore); also "tyre shops & workshops" (aggregate actor), "others". Use placeholder numbers where unknown and mark them clearly. Parameters, clamps, base rates, triggers and surprises as `placeholder`, but realistic.
**Second mini-pack (proof of generality):** create a very small second company (e.g. `generic-nordic-b2b.json`, a fictional industrial company) with a small second industry pack, so the demo can show that swapping the data changes the actors and numbers with the same engine. Keep it small.

---

## 6. The agent team (one director + specialists covering ALL areas of change)

Every agent = `{ id, role, scope (what it may change: allowed effect paths), inputs (retriever slices), prompt builder, output zod schema, mock implementation }`. Agents return **structured JSON only** (validated; on failure: one repair attempt with the validation error, then fall back to the mock output and log a warning).

| # | Agent | Role | May change (effect paths) | Model |
|---|---|---|---|---|
| 1 | **Director (Game Master)** | Orchestrates the round: decides which actors are activated and in which wave, keeps the narrative consistent, synthesises the **5 outcomes** from the reactions, checks consistency against the numbers ("numbers win"), rejects contradictory actions | Composes outcomes; no direct edits | SMART |
| 2 | **Briefing & Research agent** | Builds the Phase 0 briefing; in each round it checks whether new facts are needed (calls the ResearchProvider; mock now) and posts them to the notice board with evidence | `eventLog` (research events), `assumptions` | FAST |
| 3 | **Strategy Analyst** | Proposes 3–5 moves across **different postures**, parses custom free-text moves into a `Move`, proposes responses for the next round, explains trade-offs | none (produces Moves) | SMART |
| 4 | **Competitor agents** (one per competitor in the industry pack, created dynamically) | Each plays its company: goals, resources, reaction style, private memo; chooses actions from the competitor action menu (price match, undercut, open nearby, marketing blitz, loyalty program, supplier exclusivity, lobby, ignore…) | `actors.<self>.*`, `market.priceLevelIndex`, `market.shares` (via the model) | FAST |
| 5 | **Customer & Demand agent** | Customer segments (from the industry pack, e.g. DIY motorists, tyre-season buyers, cyclists/outdoor, B2B workshops): switching, trial, word of mouth, seasonal demand, price sensitivity | `company.kpis.awareness`, `nps`, demand modifiers | FAST |
| 6 | **Channel & Partners agent** | Landlords/shopping centres, suppliers, distributors, logistics, marketplaces: rent demands, terms, exclusivity, delivery problems, partnership offers | `actors.<partner>.*`, cost modifiers | FAST |
| 7 | **Regulator & Public agent** | Authorities, regulation, competition authority, unions/collective agreements, media and public opinion | `environment.regulatory.flags`, `environment.media`, cost modifiers | FAST |
| 8 | **CFO agent** (internal) | Cash, financing, budget discipline, demands stage-gates, reacts to losses | `company.assumptions`, finance flags | FAST |
| 9 | **Operations agent** (internal: COO + supply chain) | Logistics, DC capacity, service level, resource competition with the home markets (→ `homeMarketStrain`) | operations modifiers, `homeMarketStrain` | FAST |
| 10 | **People agent** (internal: HR + country management + sales) | Hiring in the local labour market, wages, key people leaving, incentive side effects | `staff`, people modifiers | FAST |
| 11 | **Environment & Surprise agent** | Macro shocks (interest rates, consumer confidence, FX, weather/season), rolls surprises from the list and proposes emergent surprises (e.g. a price war, a competitor bankruptcy) | `environment.*`, surprise events | FAST |
| 12 | **Red Team agent** | Challenges the Director's outcomes: finds blind spots, builds the **"worst plausible"** outcome (pre-mortem), checks that the probabilities are not overly optimistic | Adds/edits the worst-plausible outcome | SMART |
| 13 | **Scribe** | Compresses each round into the memory (`memory.summary` + last 2 round digests), updates every actor's private memo, maintains tripwires, writes the final memo | `memory`, `actors.*.memo`, `tripwires` | FAST (report: SMART) |

Deterministic (non-LLM) components that the agents depend on: **State Model** (section 9), **Probability Calibrator** (section 10), **Opportunity Engine** (section 8), **Feasibility Checker**.

**Agent prompts:** each prompt builder gets `{role card, scope, current world state (compressed), memory summary + last 2 rounds, the move being tested, relevant data slices from the Retriever, the action menu, the output schema}` and must ask for: chosen action(s) from the menu (or `custom` with justification), effects within the limits, rationale with evidence references (data ids/analogies) or an explicit "assumption", and a confidence level. Put all role cards in `agents/roles.ts` so they are easy to edit.

**Mock implementations:** deterministic, seeded (`seed` in the meta) and plausible: e.g. a competitor's mock picks "price match" with a probability given by the base rate, using a seeded RNG. The mock must produce varied, believable outputs so the demo works fully without an API key.

---

## 7. Round pipeline (orchestrator)

```
runRound(node, move):
 0. validate move → feasibility check → warnings/assumptions
 1. apply the move's deterministic lever effects (capex, pipeline, price…) → provisional world
 2. Research agent: is new information needed? → research events (mock: from the analogies)
 3. WAVE 1: Director picks the affected actors (based on the levers touched + proximity rules);
    run them IN PARALLEL (Promise.all, concurrency limit 6) → ActorActions + Effects
 4. WAVE 2 (and max WAVE 3): actors react to the wave-1 actions on the notice board
    (chain reaction: e.g. competitor A cuts prices → competitor B undercuts → the supplier squeezes terms).
    Stop when a wave produces no material effects or after 3 waves.
 5. Internal agents (CFO, Ops, People) react to the provisional world
 6. Environment agent: surprise roll + macro drift
 7. Director: cluster the reactions into exactly 5 distinct outcomes (different combinations/intensities
    of the reactions + surprises), with probabilities and rationale
 8. Red Team: checks them; ensures one is flagged worstPlausible (replace the least informative one if needed)
 9. Calibrator: adjust/normalise the probabilities (section 10)
10. For each outcome: State Model computes kpiPreview (dry-run apply on a cloned state)
11. return { outcomes, agentTrace } (agentTrace = an ordered list of every agent step for the UI animation)

chooseOutcome(node, outcomeId | "worst"):
 1. apply the effects → recompute the derived KPIs → expire temporary effects
 2. triggers → Opportunity Engine → new opportunities/threats + Analyst move suggestions
 3. Scribe: memory compression, actor memos, tripwire status update
 4. create the child Node; pathProbability = parent.pathProbability × p(outcome)
 5. advance the round/quarter + season
```
- Calls per round in live mode: aim for ≤ 15 LLM calls (Cloudflare free plan: max 50 subrequests per request). Limit the number of active actors per wave (Director chooses at most 5).
- Every step logs to `agentTrace` (`{agentId, wave, startedAt, summary, effectsCount}`) and to `eventLog`.

---

## 8. Opportunity Engine (world state changes → new possibilities)

The player must constantly see that **when the world changes, new options appear.** Two mechanisms:
1. **Deterministic trigger rules** from the industry pack, e.g.:
   - `actors.<x>.stores` decreases → opportunity "Acquire vacant prime sites from <x>"
   - `company.kpis.cash` < threshold → threat "Financing gate: cut capex or raise capital" (forces a decision)
   - `market.priceLevelIndex` falls > 5% in 1 round → threat "Price war forming"
   - `environment.season == <peak season>` → opportunity "Peak-season campaign / pop-up service"
   - `environment.regulatory.flags` contains `local_content_rule_proposed` → threat + options
   - `company.kpis.homeMarketStrain` > 1.0 → threat "Home market slipping (home-market rollout delayed)"
   - competitor posture changes to `aggressive` → threat + "defend" moves
   Rules = `{ id, when: ConditionExpr, create: OpportunityTemplate }`. Write a tiny safe expression evaluator (no `eval`): path, comparator, value, and `changedBy`/`delta` over the previous state.
2. **Analyst-generated**: the Analyst sees the state diff (previous → new) and proposes 0–3 additional opportunities with a justification.
Opportunities expire (`expiresRound`) and are shown on the decision board. Selecting an opportunity prefills a Move.

---

## 9. State Model (deterministic formulas; "AI decides, formulas keep the numbers honest")

Implement in `model/stateModel.ts`, with all parameters from the industry pack + company DB. Make it simple, explicit and tested:
- `rampFactor(ageQuarters)` = e.g. 0.4, 0.65, 0.85, 1.0 (from the pack)
- `storeRevenueQ = matureRevenuePerStoreQ × rampFactor × competitiveness × seasonFactor × macroFactor`
- `competitiveness = clamp( (1/priceIndex)^elasticity × awarenessEffect(awareness) × npsEffect × (1 − competitorPressure), 0.3, 1.6 )`
- `competitorPressure` = Σ over competitors (aggressiveness weight × local overlap) from actor states
- `onlineRevenueQ = f(awareness, channel flags, onlineShareParam)`
- `revenueQ = Σ stores + online + B2B`
- `grossMarginPct = baseGM − priceCutEffect − termsSqueeze + privateLabelEffect`
- `opexQ = stores × opexPerStoreQ + countryHQFixedQ + marketingQ + temporary costs`
- `ebitQ = revenueQ × grossMarginPct − opexQ`
- `cash(t+1) = cash(t) + ebitQ − capexThisQ − acquisitions + financing`
- `marketSharePct = revenueQ / market.sizeQ × 100`; normalise `market.shares` (others absorb the difference)
- `awareness(t+1) = awareness × (1 − decay) + marketingResponse(marketingQ)`
- `staff = stores × staffPerStore + hqStaff`
- `homeMarketStrain = (capex + management load of active moves) / company bandwidth`; if > 1 → apply penalties to the home-market KPIs (track `company.homeKpis` lightly) + create an internal event
- Clamps on every KPI; all numbers rounded for display only (keep full precision internally).
Unit-test: opening stores raises capex and staff now and revenue later; a price cut lowers GM and raises competitiveness; cash can go negative → the financing-gate threat is triggered.

---

## 10. Probability Calibrator

- Input: the Director's raw probabilities + base rates from the industry pack linked to the reaction types in each outcome.
- `p = normalise( 0.6 × p_llm + 0.4 × p_prior )`, where `p_prior` comes from the base rates of the reactions an outcome contains (product / heuristic; document it). If there is no prior, use `p_llm`.
- Constraints: each outcome 3–60%, sum = 100%, worst-plausible ≥ 5%. Round to whole percents for display (keep the sum at 100).
- Mock mode: probabilities from the base rates + seeded noise.
- Store `pathProbability` per node; show it always.
- (Optional, only if time permits) Monte Carlo: run N=200 headless mock simulations of the chosen path's policy to show an outcome distribution in Compare.

---

## 11. API (Cloudflare Pages Functions, stateless)

All endpoints are `POST` unless noted, JSON in/out, zod-validated, errors as `{error, details}` with a proper status code. Functions are thin; the logic lives in `/src/engine`.
- `GET  /api/catalog` → available countries, industries, companies (+ labels curated/ai-draft)
- `POST /api/game/new` `{companyId | companyJson, countryCode, industryId, seed?}` → `{tree (root node with the initial world state), briefing}`
- `POST /api/game/entry-options` `{state}` → the key entry decisions with preset options + defaults (assumptions)
- `POST /api/move/parse` `{state, text}` → `{move, interpretation, warnings}`
- `POST /api/move/suggest` `{state}` → `{moves[3..5], opportunities}`
- `POST /api/round/run` `{node, move}` → `{outcomes[5], agentTrace, warnings}`
- `POST /api/round/choose` `{node, outcomes, outcomeId | "worst", move}` → `{childNode, opportunities, suggestedMoves}`
- `POST /api/report` `{tree, pathLeafIds[]}` → `{compare, memo: {plans, contingencies, decisionPoints, risks, signalsToWatch}, markdown}`
- Env: `LLM_MODE` (`mock|live`, default `mock`; `live` only if `OPENROUTER_API_KEY` is set), `MODEL_FAST`, `MODEL_SMART`, `OPENROUTER_API_KEY`, optional `FIRECRAWL_API_KEY` (only stubbed for now).
- Request time: run actor calls in parallel; set timeouts (e.g. 25 s per LLM call) with a fallback to the mock output for that agent + a warning in `agentTrace`, so a round never hangs.

---

## 12. Frontend & design (second priority, but it must feel designed, not "AI slop")

### Visual direction: "strategy war room / mission control", futuristic but calm and clear
References to study for feel (do not copy): **Linear** (precision, restraint, crisp typography), **Vercel** (dark, grid, high-contrast type), **Raycast** (polished dark UI, subtle depth), **Stripe** (motion with purpose, data clarity), **Teenage Engineering / Nothing** (industrial, mono type, dot-matrix details), **Bloomberg Terminal / mission-control consoles** (dense information, but legible), strategy games like **Civilization** or **Frostpunk** (a turn-based feel, the "end turn" moment).

### Design system (follow it)
- **Palette:** near-black graphite background (`#0B0C0E` / panels `#121418`), hairline borders `#23262D`, primary text `#E8E9EC`, muted text `#8A8F98`. **ONE accent:** signal orange `#FF6A1A` (the player's move, primary actions). Status colours used sparingly: green `#3DDC97` (positive delta), red `#FF4D5E` (negative delta / threat), amber `#FFB020` (warning). **No purple/blue gradients, no glassmorphism, no rainbow charts, no emoji.**
- **Type:** UI text **Inter Tight** or **Geist**; numbers, IDs, KPIs, probabilities and timestamps in **JetBrains Mono** or **IBM Plex Mono** (tabular numbers). Big confident KPI numbers. Small-caps/uppercase micro-labels with letter-spacing.
- **Layout:** a 12-column grid with visible faint grid lines/coordinates in the background (very subtle). Sharp or small radius (≤ 6px). Dense but aligned. No card soup with large rounded corners and drop shadows.
- **Motion (framer-motion), with purpose only:**
  - KPI numbers **tick/count** to the new values when the world updates; deltas flash green/red briefly
  - **Agent network view** during "Actors react": actors as nodes in a radial/force layout around the company; nodes **pulse** when they act, **edges animate** (travelling dots) when one actor reacts to another; wave 1 → 2 → 3 visibly propagates. Replay this from `agentTrace` (sequential reveal with ~300–600 ms per step; there's a "skip" button)
  - The **5 outcome cards** deal in like cards; the probability bars fill; hover reveals the rationale
  - **"End turn / Commit"**: a satisfying but short transition to the next quarter (a timeline marker moves)
  - Respect `prefers-reduced-motion`
- **Signature elements:** a **timeline rail** at the bottom (Q1 2027 … Q2 2029) with the current position and markers for decisions/surprises; a **decision tree minimap** (bottom right or a drawer) where you can click any node to branch; a **path probability** readout always visible in the header (e.g. `PATH P = 7.4%`); an **event ticker** (the latest notice-board events scrolling in mono type).

### Screens
1. **Start**: pick a company (or upload JSON) + country + industry pack → "Start briefing". Show the data-confidence labels.
2. **Briefing (Phase 0)**: market at a glance, competitor table, regulation, analogies (lessons from previous entrants), company fit, data confidence. CTA "Make entry decisions".
3. **Entry setup (Phase 1)**: the 5 key decisions as large option selectors + custom text; a collapsible "Defaults & assumptions" list (editable); a live preview of year-1 capex/cash from the state model; "Commit entry move".
4. **War room (Phase 2 loop)**: left = the world state (KPIs with sparklines, footprint per city, market shares bar); centre = the step stepper (Choose move → Actors react → Update world → Company responds → Next round) + the current step content (decision board / agent network animation / 5 outcomes); right = opportunities & threats + the event ticker + tripwires; bottom = the timeline rail + tree minimap. Buttons: "Worst plausible", "Back to node…", "Compare & report".
5. **Compare & Report (Phase 3)**: select 2–4 paths → KPI trajectory chart (small multiples), path probabilities, "where it broke" markers, the strengthening suggestions; the memo sections (Plans, Contingencies, Decision points, Risks, Signals to watch as a tripwire table) + "Export Markdown/JSON".
Every number shows a tooltip with its source/assumption when relevant (`confidence` label). Make the empty, loading and error states deliberate (skeletons with mono text like `RUNNING WAVE 2 · 4 AGENTS`).

---

## 13. Headless CLI + tests (proof that the backend works)

- `npm run sim -- --company thansen --country FI --industry auto-retail --rounds 10 --seed 42 [--live]` runs a full game headless: an automatic player (picks the analyst's first move or "keep plan", picks the most probable outcome; with `--policy worst` picks the worst plausible) and prints a compact per-round table (round, move, chosen outcome, p, path p, revenue, EBIT, cash, share, opportunities) and writes `out/sim-<seed>.json` + `out/memo-<seed>.md`.
- Tests (vitest), minimum:
  - schemas: the seed data validates; an invalid company JSON fails with a readable error
  - state model: the store opening / price cut / cash-gate behaviours (section 9)
  - effects: whitelist rejection, clamping, temporary effect expiry
  - calibrator: sum = 100, bounds, worst-plausible ≥ 5%
  - orchestrator (mock): a round returns exactly 5 outcomes, a deterministic result with the same seed, branching keeps the parent unchanged
  - opportunity engine: the price-war and cash-gate triggers fire
  - **generality:** running the sim with the second mini company/pack works with no code changes
  - LLM JSON repair: malformed JSON → repair → fallback to mock

---

## 14. Milestones (do them in this order; commit + push + update PROGRESS.md after each)

**Budget guidance:** the backend (M0–M4) is ~60% of your effort. Don't start the UI until `npm run sim` works in mock mode.

- **M0 — Scaffold (short):** Vite React TS + `/functions` + `/src/engine` + vitest + zod + scripts; `.env.example`, `.gitignore` (incl. `.dev.vars`, `out/`), `PROGRESS.md`, `DECISIONS.md`, a basic README. A placeholder page that says "ReCon War Game". Make sure `npm run build` produces `dist/` and the Functions work in Cloudflare Pages (build command `npm run build`, output `dist`).
- **M1 — Domain + world + state model:** types, zod schemas, effect whitelist/clamps/reducer, derived KPIs, the state model, levers, feasibility, tree utilities, calibrator + tests.
- **M2 — Data layer:** the provider interfaces, file provider, retriever, seed data (FI country, auto-retail pack, Thansen, the second mini company/pack), JSON Schema export, `data/README.md` + tests.
- **M3 — Agent team + orchestrator (mock):** the LLM client interface, mock + OpenRouter implementations, JSON repair, all 13 agents (role cards, prompt builders, schemas, mocks), the round pipeline with waves, the Director + Red Team + Calibrator, the opportunity engine, the Scribe/memory, the tripwires, the report generator; **`npm run sim` works for 10 rounds in mock mode** + tests.
- **M4 — API:** all endpoints in Cloudflare Pages Functions, using the engine; a simple local dev setup; API smoke tests (call the handlers directly in vitest).
- **M5 — UI core:** the design system (tokens, fonts, grid), Start → Briefing → Entry setup → War room loop with the agent network animation, the 5 outcome cards, choosing, KPI ticking, the opportunities panel, the timeline rail, the tree minimap with branching, localStorage persistence of the game.
- **M6 — Compare & Report UI + Worst plausible + custom move parsing UI + company JSON upload.**
- **M7 — Polish:** empty/loading/error states, reduced motion, README (how to run, how to deploy to Cloudflare Pages, env vars, how to add a country/industry/company pack, the architecture diagram as Mermaid), a demo script in `docs/demo-script.md` (the 3-minute click path for the pitch).
- **Stretch (only if everything above is done):** Monte Carlo in Compare; a ResearchProvider Firecrawl implementation behind `FIRECRAWL_API_KEY`; "AI-generated draft industry pack" generation via an endpoint (the Research agent builds a pack JSON for a new industry, labelled `ai_generated_draft`).

When finished: `STATUS: DONE` at the top of `PROGRESS.md`, final commit + push. If you are not finished when the session ends, the HANDOFF section (rule 8) must already describe exactly what remains.

---

## 15. Quality bar / definition of done

- `npm install && npm run build && npm test && npm run sim -- --rounds 10` all succeed without any API keys.
- The demo flow works end to end in mock mode in the browser: briefing → entry decisions → 10 rounds with branching → Compare & memo.
- With `OPENROUTER_API_KEY` + `LLM_MODE=live`, the same flow runs with real agents (graceful fallback per agent on errors/timeouts).
- No Thansen/Finland/auto-retail specifics in the engine code (grep for "Thansen", "Motonet", "Finland" in `/src/engine` should return nothing apart from tests/fixtures).
- Every number in the UI can be traced to a formula + data/assumption; every agent action has a rationale + evidence or an explicit "assumption".
- The UI follows the design spec in section 12 (one accent colour, mono numbers, purposeful motion, no generic gradient/glass/emoji look).
