# ReCon War Game — Part 1 build plan

**Spec (binding, in precedence order):**
1. `AGENTS.md` (repo root) — coordination protocol: claims, branch `ttaika/recon-build`, hooks.
2. `prompts/recon-demo/PART_1_BUILD.md` — our scope (the ~90% build).
3. `prompts/recon-demo/AGENTS.md` — the ReCon autonomy rules (never wait, no interactive commands, keep the repo green, static-site fallback). Its branch name `sim-prototype` is overridden by (1)/(2).
4. `prompts/recon-demo/PROMPT_UPDATE.md` — wins over PROMPT.md wherever they conflict.
5. `prompts/recon-demo/PROMPT.md` — the master prompt (sections §0–§15).

Every task brief below names the spec sections it implements. **Read those sections in full before coding**; the brief adds the interface contracts that tie tasks together.

## Global Constraints

- **Stack (fixed, PROMPT §3):** TypeScript everywhere, Node 20+, one root `package.json` with `"type": "module"`. Vite + React + TS frontend, `framer-motion`, `@fontsource/*` fonts, `zod`, `zod-to-json-schema`, `vitest`, `tsx` for scripts. Cloudflare Pages Functions in `/functions/api/`. npm registry is reachable; use `npm install --no-audit --no-fund`.
- **Engine purity:** `/src/engine/**` has no framework dependencies (only `zod`), no Node built-ins (`fs`, `path`, `crypto`), no `Math.random()`, no `Date.now()` inside logic that must be deterministic (timestamps come from an injected clock or are derived from round). It must run in Node, Cloudflare Workers and the browser.
- **Generality (PROMPT §15):** `grep -riE "thansen|motonet|finland|biltema|puuilo|tokmanni|tyre" src/engine` returns nothing. Every company/country/industry specific value lives in `/data/**` JSON. Season labels are generic strings from the industry pack.
- **LLMs never write numbers directly.** They return `Effect[]`; effects are whitelisted (`world/paths.ts`), clamped (industry pack limits), applied deterministically; derived KPIs are always recomputed by the state model.
- **Honesty rule (PROMPT_UPDATE U4):** API output fields are named `simShare`, `plausibility` (`"high"|"medium"|"low"`), `pathPlausibility`, `estimatedLikelihood`. The words `probability`/`pathProbability` must not appear as field names in API outputs or UI labels. UI label: `PATH PLAUSIBILITY (UNCALIBRATED)`, tooltip "Frequency within generated simulations, not a calibrated forecast."
- **Provenance + confidence on every fact (U1):** `provenance: "fact"|"user_provided"|"inferred"|"assumption"`, `confidence: "verified"|"estimate"|"assumption"|"placeholder"`.
- **Determinism:** all randomness goes through `src/engine/rng.ts` (seeded, stream-keyed). Same seed + same inputs ⇒ identical output. Counterfactuals use common random numbers: surprise/macro streams are keyed by `(seed, nodeId-of-decision-point, round, "surprise")`, never by the move.
- **Immutability:** functions that produce a new world state never mutate their input (`structuredClone` then modify). Tree nodes are never changed after creation, except that a parent records which children exist.
- **Mock mode is complete:** `LLM_MODE=mock` (the default) runs everything with no network and no keys. Live mode = OpenRouter only when `OPENROUTER_API_KEY` is set; per-agent fallback to mock on error/timeout (25 s).
- **LLM budget:** ≤ ~15 LLM calls per decision in live mode (U11).
- **Scripts that must exist and exit on their own:** `npm run build` (typecheck + `vite build` → `dist/`), `npm test` (= `vitest run`), `npm run sim -- --rounds 10`, `npm run schemas` (writes `data/schemas/*.json`). `npm run dev` = Vite with a dev middleware that serves `/api/*` from the same router.
- **Static fallback (ReCon AGENTS §5):** `vite.config.ts` uses `base: './'`; no path routing (state-based screens or hash routing); if `/api/*` is unreachable the app runs the same router in-browser in mock mode and shows a `MOCK · IN-BROWSER` badge.
- **Never commit secrets:** `.dev.vars` and `.env` are gitignored; `.env.example` documents `LLM_MODE`, `MODEL_FAST`, `MODEL_SMART`, `OPENROUTER_API_KEY`, `FIRECRAWL_API_KEY`.
- **UI language English**, code comments English.
- **Design system (PROMPT §12):** background `#0B0C0E`, panels `#121418`, hairlines `#23262D`, text `#E8E9EC`, muted `#8A8F98`, ONE accent `#FF6A1A`, green `#3DDC97`, red `#FF4D5E`, amber `#FFB020`. Inter Tight (UI) + JetBrains Mono (numbers, tabular). Radius ≤ 6px. No purple/blue gradients, no glassmorphism, no rainbow charts, no emoji. Respect `prefers-reduced-motion`.
- **Coordination:** you are working as agent `ttaika` on branch `ttaika/recon-build`. The claimed paths are: `src/ functions/ data/ scripts/ tests/ docs/ public/ package.json package-lock.json tsconfig.json tsconfig.node.json vite.config.ts vitest.config.ts index.html .gitignore .env.example wrangler.toml README.md PROGRESS.md DECISIONS.md`. Only create/edit files inside these. If you need another root file, stop and report NEEDS_CONTEXT. Never touch `research/`, `prompts/`, `.agents/`, `.githooks/`, `.claude/`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`. Never use `--no-verify`. Commit with `git add <your files>` (not `git add -A`) and `git commit -m "..."`; the pre-commit hook verifies claims and the post-commit hook posts to the chat — that is expected. Do not push; the controller pushes.
- **Commit message trailer:** end every commit message with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Handoff:** every task updates `PROGRESS.md` (milestone checklist + the `## HANDOFF` block from PROMPT §0.8) and appends its decisions to `DECISIONS.md` in the same commit as its code.

## Cross-task interface contracts

These names are fixed so tasks fit together. A task may add exports but must not rename these.

- `src/engine/schemas.ts` — zod schemas, each named `<Name>Schema`. `src/engine/types.ts` — `export type <Name> = z.infer<typeof <Name>Schema>` for each, plus non-data TS types (contexts, provider interfaces). Core names: `WorldState, ActorState, Kpis, Effect, WorldEvent, Evidence, Move, LeverAction, LeverId, Outcome` (kept for compatibility) **and the U4/U5 types** `ReactionOption, ActorReaction, ReactionTree, Trajectory, Mechanism, FutureWorld, CausalStep, TrajectoryStats, Opportunity, Tripwire, Assumption, GameTree, TreeNode, CountryPack, IndustryPack, CompanyProfile, TriggerRule, ConditionExpr, SurpriseDef, BaseRate, AgentTraceStep, GameContextRef`.
- `FutureWorld { id, kind: "baseline"|"critical_risk"|"discovery"|"other", title, narrative, simShare (0..1), plausibility, estimatedLikelihood (0..1, calibrator output), trajectoryIds[], effects: Effect[], reactions: ActorReaction[], causalTimeline: CausalStep[], mechanismIds[], kpiPreview: Partial<Kpis>, distribution?: {kpi, bands:{label, share}[]}[], rationale: Evidence[], newOpportunityHints[], isCriticalRisk: boolean }`.
- `TreeNode { id, parentId, round, kind: "root"|"decision"|"outcome", state: WorldState, moveTaken?: Move, worlds?: FutureWorld[], mechanisms?: Mechanism[], chosenWorldId?, pathPlausibility, diffFromParent?, createdAt }`. Decision branch = the move chosen at a node; outcome branch = the world chosen. A child node is created per (move, chosen world); its `kind` is `"outcome"` and it records `moveTaken`. (U6 styling distinguishes the edge types.)
- `WorldState` = PROMPT §4.1 + `meta.strategicQuestion`, `meta.companyId`, `meta.countryCode`, `meta.industryId`, `company.commitments[]` (U7), `causalTimeline`, `mechanisms`, `signals` (= tripwires), `nextActions: Move[]`, `temporaryEffects[]` (active effects with `expiresRound`).
- `GameContext { company: CompanyProfile, country: CountryPack, industry: IndustryPack }` — resolved from `GameContextRef { companyId?, companyJson?, countryCode, industryId }` by `resolveContext(ref, providers)` in `src/engine/data/`.
- RNG: `src/engine/rng.ts` exports `createRng(...keys: (string|number)[]): Rng` with `next() → [0,1)`, `int(min, maxInclusive)`, `pick<T>(arr)`, `chance(p)`, `normal(mean, sd)`, `fork(...keys)`. Keys are hashed (e.g. FNV-1a/xmur3) into a seed for mulberry32/sfc32.
- World ops (`src/engine/world/`): `applyEffects(state, effects, ctx, opts) → { state, applied: Effect[], rejected: {effect, reason}[] }`, `expireTemporaryEffects(state) → state`, `isAllowedPath(path, scope?)`, `visibleStateFor(actorType, actorId, state) → VisibleState`, consistency validators `validateProposal(state, proposal, ctx) → { ok, adjusted, violations[] }`, tree utils `createRoot`, `addChild`, `pathTo(nodeId)`, `leaves()`.
- Conditions: `src/engine/world/conditions.ts` `evaluateCondition(expr: ConditionExpr, state, prevState?) → boolean` (no `eval`; supports path, comparator `< <= > >= == != contains`, `delta`/`deltaPct`/`changedBy` over prev state, `all`/`any` combinators).
- Model (`src/engine/model/`): `recomputeDerived(state, ctx: GameContext) → WorldState` (`stateModel.ts`), `applyMove(state, move, ctx) → { state, events, warnings }` (`levers.ts`), `checkFeasibility(state, move, ctx) → { feasible, warnings[], requiredAssumptions: Assumption[] }` (`feasibility.ts`), `calibrate(worlds, ctx) → worlds` (`calibrator.ts`).
- LLM (`src/engine/llm/`): `LlmClient { completeJson<T>(req: { agentId, tier: "fast"|"smart", system, user, schema: ZodType<T>, timeoutMs? }): Promise<{ ok: true, value: T } | { ok: false, error }> }`; `createLlmClient(env)` returns mock or OpenRouter; `repairJson(text)`.
- Agents (`src/engine/agents/`): `roles.ts` holds all role cards. Each agent: `AgentDef { id, role, group: "red"|"green"|"blue_internal"|"white", tier, scope: string[] (allowed effect path patterns), buildPrompt(ctx), outputSchema, mock(ctx, rng) }`. `runAgent(def, ctx, llm, rng) → { output, trace: AgentTraceStep, warnings }` handles live → validate → one repair → mock fallback.
- Orchestrator (`src/engine/orchestrator/`): `runRound(node, move, gameCtx, deps) → { worlds, mechanisms, trajectoryStats, reactionTree, agentTrace, warnings }`; `moreFutures(node, move, reactionTree, gameCtx, deps, { resampleSeed }) → same shape`; `chooseWorld(tree, nodeId, move, worlds, worldId | "worst", gameCtx, deps) → { tree, childNode, opportunities, suggestedMoves }`; `suggestMoves(state, gameCtx, deps) → { moves, opportunities }`; `parseMove(state, text, gameCtx, deps) → { move, interpretation, warnings, requiredAssumptions }`; `newGame(ref, seed, strategicQuestion?) → { tree, briefing }`; `entryOptions(state, gameCtx) → { decisions, defaults }`.
- Report (`src/engine/report/`): `buildReport(tree, leafIds, gameCtx) → { compare, memo: { plans, contingencies, decisionPoints, risks, signalsToWatch, assumptionRegister, conditionalStrategy }, markdown }`.
- API (`src/api/router.ts`): `handleApi(request: Request, env: Env) → Promise<Response>`, used by `functions/api/[[path]].ts`, by the Vite dev middleware and by the in-browser fallback. Endpoints exactly as PROMPT §11 as amended by U11 (`/api/round/run` returns `{ worlds, mechanisms, trajectoryStats, agentTrace, warnings, reactionTree }`; plus `/api/round/more`). Every POST body after `game/new` carries `context: GameContextRef`.
- Data bundle: `data/bundle.ts` statically imports every JSON pack (`import x from "./companies/thansen.json"`) and exports a `DataBundle`; `src/engine/data/fileProvider.ts` implements `CountryDataProvider`/`CompanyDataProvider` over a `DataBundle`. Adding a pack = add JSON + one import line in `data/bundle.ts` (no engine change).
- Frontend (`src/app/`): `src/app/api/client.ts` exposes typed calls for every endpoint; tries `fetch("./api/...")` (relative), on network failure/404 falls back to `handleApi` in-browser and sets `mode: "mock-in-browser"`. Game persisted in `localStorage` key `recon.game.v1`.

---

## Task 1: Scaffold (M0)

**Model tier:** standard. **Spec:** PROMPT §0, §3 (folder structure), §14 M0; ReCon AGENTS §2, §5.

Create by hand (no `npm create`, no interactive CLIs):
- `package.json` (`"type": "module"`, `"engines": {"node": ">=20"}`), scripts: `dev` (vite), `build` (`tsc -p tsconfig.json --noEmit && vite build`), `test` (`vitest run`), `sim` (`tsx scripts/sim.ts`), `schemas` (`tsx scripts/export-schemas.ts`), `typecheck`. Dependencies: react, react-dom, framer-motion, zod, @fontsource/inter-tight, @fontsource/jetbrains-mono. devDependencies: typescript, vite, @vitejs/plugin-react, vitest, tsx, zod-to-json-schema, @types/react, @types/react-dom, @types/node, @cloudflare/workers-types. Install them and commit `package-lock.json`.
- `tsconfig.json` (strict, `moduleResolution: "bundler"`, `resolveJsonModule`, `jsx: react-jsx`, includes `src`, `functions`, `scripts`, `tests`, `data`), `tsconfig.node.json` if needed for `vite.config.ts`.
- `vite.config.ts` with `base: './'`, React plugin, and a dev-server plugin stub `apiDevMiddleware()` that forwards `/api/*` to `src/api/router.ts` `handleApi` (implemented as a stub returning `{ok:true}` for `GET /api/health` and 404 JSON otherwise — Task 10 fills the router). `vitest.config.ts` (node environment, `tests/**/*.test.ts`).
- `index.html` + `src/app/main.tsx` + `src/app/App.tsx` placeholder page that says "ReCon War Game".
- `functions/api/[[path]].ts` — Cloudflare Pages Function `onRequest` that calls `handleApi(context.request, context.env)`.
- `src/api/router.ts` stub (above), `src/engine/index.ts` empty barrel, the empty folders from PROMPT §3 as needed (only create files that have content; a `README.md` per folder is not needed).
- `wrangler.toml` minimal for Pages (`pages_build_output_dir = "dist"`, `compatibility_date`, `nodejs_compat` not required).
- `.gitignore` (node_modules, dist, out, .dev.vars, .env, .wrangler, coverage, .superpowers), `.env.example`.
- `PROGRESS.md` (milestones M0–M7 + evidence import, with `## HANDOFF` at top), `DECISIONS.md`, and update the root `README.md`: keep the existing coordination content, add a top section "ReCon War Game" with how to run (`npm install`, `npm run dev`, `npm test`, `npm run sim`, `npm run build`). Product tagline: *"Don't predict the future. Explore it before committing to it."*
- One smoke test `tests/smoke.test.ts` (imports the router, `GET /api/health` returns 200).

**Done when:** `npm install`, `npm run build` (produces `dist/index.html`), `npm test` all pass.

## Task 2: Domain types, schemas, config, RNG (M1 part 1)

**Model tier:** most capable. **Spec:** PROMPT §4 (all), §5.1–5.2 (pack/profile shapes), §6 (agent output needs), §8 (trigger rule shape), §10; PROMPT_UPDATE U1, U2 (`requiredAssumptions`), U3 (agent interface data: `observes/wants/canDo/triggers` as data), U4 (Mechanism, simShare, plausibility), U5 (FutureWorld fields), U6 (node kinds), U7 (commitments).

Implement `src/engine/schemas.ts`, `src/engine/types.ts`, `src/engine/config.ts`, `src/engine/rng.ts` exactly per the interface contracts above.
- `CountryPackSchema`, `IndustryPackSchema`, `CompanyProfileSchema` must be complete enough that Task 3 can write the seed data and Task 5 can read every parameter its formulas need: PROMPT §9 lists them (ramp curve, mature revenue per store per quarter, opex per store, capex per store, price elasticity, awareness curve/decay, marketing response, online share param, B2B, base GM, country HQ fixed cost, staff per store, HQ staff, opening lead time in quarters, management bandwidth, clamps per path, base rates, trigger rules, surprises with probabilities, season calendar with seasonFactor per quarter, competitor action menu, customer segments, partner types, actors with type/posture/resources/reaction style/incentives/visibility class). Every leaf fact that comes from research is a `Fact<T> = { value: T, confidence, provenance, source?, asOf?, notes? }` — use a helper `factOf(schema)`. Packs carry `meta: { id, version, label: "curated"|"ai_generated_draft", updatedAt }`.
- Effect `op` enum, `durationRounds`, `reason`; `Evidence.kind` includes `"research"`.
- `config.ts`: `DEFAULTS` (trajectories N=300, beam width 5, depth 4, worlds 3 (min 3 max 5), max waves 3, max actors per wave 5, concurrency 6, LLM timeout 25 000 ms, selection weights for Plausibility/Impact/Novelty/Diversity/Actionability with a comment documenting them, calibrator blend 0.6/0.4 and bounds 3%–60%, critical-risk floor 5%), `MODEL_DEFAULTS` for fast/smart with the comment "verify on openrouter.ai/models", and `readEnv(env)` that resolves `LLM_MODE` (live only if `OPENROUTER_API_KEY` set).
- `rng.ts` per contract, with tests.
- Tests `tests/schemas.test.ts` (a minimal valid fixture object for each top-level schema parses; an invalid company JSON fails with a readable message — export `formatZodError(err)` for readable messages) and `tests/rng.test.ts` (determinism, stream independence, ranges).
- Put shared test fixtures in `tests/fixtures/` (a tiny generic company + country + industry pack built in TS, no real-world names) — later tasks reuse them.

## Task 3: Data layer + seed data (M2)

**Model tier:** standard. **Spec:** PROMPT §5 (all of it, incl. 5.4 seed facts), §6 (retriever slices per agent), §13 tests "schemas" and "generality"; PROMPT_UPDATE U1 (provenance), U3 (incentives, visibility classes as data).

- Seed JSON: `data/countries/FI/country.json`, `data/countries/FI/industries/auto-retail.json`, `data/companies/thansen.json`, plus the second mini pack: `data/companies/generic-nordic-b2b.json` (fictional) and a small second industry pack (e.g. `data/countries/FI/industries/industrial-supplies.json`, fictional actors). Follow §5.4 for facts and confidence; every uncertain number is `placeholder`/`estimate` with `provenance` `assumption`/`fact`/`user_provided` as appropriate. Include competitors Motonet, Biltema, Puuilo, Tokmanni, the tyre-shops aggregate and "others"; customer segments; partner types; regulators/public actors; analogies (Lidl, Biltema, Clas Ohlson, Jula); base rates; ≥ 8 trigger rules covering every example in PROMPT §8; ≥ 8 surprises; season calendar (generic labels in the engine, the pack names them); clamps.
- Numbers must be internally consistent so the state model gives believable results: e.g. a pilot of 3 stores should take several quarters to break even; a national rollout without financing should trip the cash gate within ~4–6 quarters. Document the derivations of placeholders in `data/README.md`.
- `data/bundle.ts` per contract. `src/engine/data/providers.ts` (interfaces `CountryDataProvider`, `CompanyDataProvider`, `ResearchProvider`, `Retriever` from PROMPT §5.3), `fileProvider.ts`, `resolveContext.ts`, `retriever.ts` (tag/keyword based slices per agent id/role), `research.ts` (mock ResearchProvider that returns evidence from the analogies; a Firecrawl stub that throws "not implemented" unless `FIRECRAWL_API_KEY`).
- `scripts/export-schemas.ts` → `data/schemas/country.schema.json`, `industry.schema.json`, `company.schema.json` (+ any others useful); run it and commit the output.
- `data/README.md` explaining every field, provenance/confidence labels, and how to add a country/industry/company pack, and how Part 2's `research/recon-finland/evidence.json` rows map onto pack fields.
- Tests: all seed packs validate; the second company + second pack resolve via `resolveContext`; retriever gives a competitor agent its own record and not the company's cash.
- Keep `src/engine` free of real-world names (Global Constraints grep).

## Task 4: World layer — effects, paths, visibility, consistency, conditions, tree, opportunity engine (M1 part 2)

**Model tier:** most capable. **Spec:** PROMPT §4.2, §4.5, §4.6, §8; PROMPT_UPDATE U3 (visibility), U6 (immutability, node kinds), U7 (all six consistency rules, each tested).

Implement in `src/engine/world/`: `paths.ts` (whitelist with patterns such as `actors.*.posture`, per-agent scope matching), `effects.ts` (apply with ops add/mul/set/push/remove, clamping from the industry pack, temporary effects recorded with `expiresRound` and reverted/expired by `expireTemporaryEffects`, every applied change appends a `WorldEvent`), `visibility.ts`, `consistency.ts`, `conditions.ts`, `tree.ts`, `initialState.ts` (`buildInitialState(ctx, seed, strategicQuestion) → WorldState` = World State 0 from the packs), and `src/engine/opportunities/engine.ts` (`detectOpportunities(prev, next, ctx) → Opportunity[]` from pack trigger rules, expiry handling, dedupe). Derived KPI recompute is Task 5; here call an injected `recompute` hook or leave KPIs untouched — do not implement formulas.

Tests (`tests/effects.test.ts`, `tests/visibility.test.ts`, `tests/consistency.test.ts`, `tests/conditions.test.ts`, `tests/tree.test.ts`, `tests/opportunities.test.ts`): whitelist rejection, clamping, temporary effect expiry, visibility hides company cash/plans from competitors, each U7 rule, condition evaluator incl. delta, branching keeps the parent unchanged, price-war and cash-gate triggers fire (use the Task 2 fixtures plus the Task 3 seed pack).

## Task 5: State model, levers, feasibility, calibrator (M1 part 3)

**Model tier:** most capable. **Spec:** PROMPT §4.3 (levers, feasibility), §9 (all formulas), §10 + PROMPT_UPDATE U4 honesty rule (calibrator output = `estimatedLikelihood`), U7 (lead times, cash can't be spent twice).

Implement `src/engine/model/stateModel.ts`, `levers.ts` (a deterministic effect function per `LeverId`; parameters from packs; store openings go to pipeline and open after the pack's lead time; acquisitions; price changes; marketing; channel flags; exit), `feasibility.ts`, `calibrator.ts`. `homeMarketStrain` per §9 with internal event when > 1.

Tests (`tests/stateModel.test.ts`, `tests/levers.test.ts`, `tests/feasibility.test.ts`, `tests/calibrator.test.ts`): opening stores raises capex and staff now and revenue later; a price cut lowers GM and raises competitiveness; cash can go negative → cash-gate trigger fires (via the Task 4 engine); calibrator bounds (each 3–60%, sum 100, critical-risk ≥ 5%, integer display rounding keeps the sum at 100); infeasible moves get warnings + required assumptions, not blocks.

## Task 6: LLM layer + agent team (M3 part 1)

**Model tier:** most capable. **Spec:** PROMPT §6 (all 13 agents), §7 (call budget, timeouts), §11 env; PROMPT_UPDATE U2 (`requiredAssumptions`), U3 (common agent interface, incentives not personalities, visibility, cross-group chains), U4 step 1 (each actor returns 2–3 alternative reactions with rough likelihoods).

- `src/engine/llm/`: `client.ts` (interface + `createLlmClient`), `openrouter.ts` (fetch-based, `response_format: {type:"json_object"}`, timeout via AbortController, headers without user PII), `mock.ts`, `repair.ts` (`repairJson`: strip code fences, trailing commas, extract first JSON object; then zod validate; one LLM repair attempt with the validation error; then fallback).
- `src/engine/agents/`: `roles.ts` (all role cards), `defs/*.ts` or one file per group, `promptBuilder.ts` (assembles role card, scope, compressed visible world, memory summary + last 2 rounds, the move, retriever slices, action menu, output schema — every actor only sees `visibleStateFor` output), `runAgent.ts`, `registry.ts` (competitor agents created dynamically per competitor in the industry pack; external/internal stakeholder agents from pack actors — adding an actor = adding data). Mocks are seeded, use pack base rates, and produce varied believable text built from pack data (no real-world names in code).
- Agent outputs: actor agents return `ActorReaction { actorId, options: ReactionOption[2..3] }` where `ReactionOption { id, action (from menu or "custom"), label, narrative, likelihood (rough, 0..1), effects: Effect[], rationale: Evidence[], confidence, reactsTo?: eventId[] }`. Director, Analyst, Red Team, Scribe, Briefing, Environment have their own schemas.
- Tests: JSON repair (malformed → repaired; irreparable → mock fallback with warning), mock determinism, out-of-scope effects from an agent are rejected, an agent prompt for a competitor does not contain the company's cash (visibility), registry creates one agent per pack competitor for both seed packs.

## Task 7: Round pipeline — reaction tree, trajectory sampling, mechanisms, scenario selection (M3 part 2)

**Model tier:** most capable. **Spec:** PROMPT §7 steps 0–6 and 11; PROMPT_UPDATE U4 (overrides §7 steps 7–10 and §10), U5, U6 (common random numbers), U7.

Implement `src/engine/orchestrator/`: `runRound.ts` (validate + feasibility → apply move levers → research agent → waves 1..3 of actor reaction options with Director activation (≤ 5 actors per wave, concurrency 6) and chain reactions across groups → internal agents → environment surprise options → reaction tree), `sampling.ts` (N trajectories through the reaction tree + surprise list with seeded RNG; beam search width 5 depth ≤ 4 by likelihood × impact; each trajectory applied with `applyEffects` + `recomputeDerived` + consistency validation on a cloned state; keep it fast: target < 300 ms for N=300 in Node), `patterns.ts` (deterministic stats: recurring reactions, co-occurring chains, KPI thresholds/tipping points, divergence factors → `Mechanism[]` with `frequency`; then 1 LLM call (Director/smart) to title/explain them, mock in mock mode), `selection.ts` (cluster trajectories, score clusters on Plausibility/Impact/Novelty/Diversity/Actionability with the documented weights, pick 3 worlds: Baseline, Critical Risk, Discovery; flexible categories per U4; build each `FutureWorld` with `simShare`, `plausibility` label, `causalTimeline`, `distribution` bands, `kpiPreview` from the state model, then the calibrator for `estimatedLikelihood`; 1 LLM call for narratives), `redTeam.ts` (ensures a critical-risk world exists and checks optimism), `moreFutures.ts` (re-sample from the same reaction tree with a new sample seed, no LLM reaction calls), and `trace.ts` (ordered `AgentTraceStep[]` for the UI animation: `{agentId, group, wave, startedAt, summary, effectsCount, reactsTo[]}`).

Tests: N trajectories sampled deterministically with a seed; a round returns 3 diverse worlds incl. one critical risk; same seed ⇒ identical result; counterfactual: two different moves at the same node with the same seed share the surprise draws (differences come from the decision); no output field is named `probability`; live-mode LLM call count per decision ≤ 15 (count calls on a fake live client).

## Task 8: Choose, branching, scribe, tripwires, move suggestion & parsing, briefing, new game (M3 part 3)

**Model tier:** most capable. **Spec:** PROMPT §2 Phase 0–2, §7 `chooseOutcome`, §8 analyst opportunities, §6 Scribe/Briefing/Analyst; PROMPT_UPDATE U1 (World State 0, strategic question), U2 (three ways to decide, `requiredAssumptions`, "no intervention"), U5 (diffFromParent, nextActions, signals), U6 (inherit parent, immutable, both branch kinds).

Implement `orchestrator/chooseWorld.ts`, `orchestrator/newGame.ts` (+ briefing: market at a glance, competitor table, regulation, analogies + base rates, company fit, data confidence, narrative template in mock), `orchestrator/entryOptions.ts` (5 key decisions with 3–5 presets from the packs + defaults as editable assumptions; generic, derived from pack data), `orchestrator/suggestMoves.ts` (3–5 moves across ≥ 3 different postures + "keep current plan"; opportunity-prefilled moves), `orchestrator/parseMove.ts` (free text → Move; mock = keyword/lever parser over pack vocabulary; unmappable parts → low-confidence assumptions + warnings; `interpretation` string "I understood this as: …"), `world/diff.ts` (`diffFromParent`), `agents` Scribe memory compression + actor memos + tripwire status, `report/tripwires.ts` (tripwire generation/status). Export everything from `src/engine/index.ts`.

Tests: choosing a world creates a child whose `pathPlausibility = parent × simShare`, parent unchanged; choosing "worst" picks the critical-risk world; a 2-level branch inherits commitments and history; suggestMoves returns ≥ 3 postures; parseMove("open 3 stores in Tampere and cut prices 5%") yields capacity + location + price lever actions; an underspecified text yields `requiredAssumptions`; entryOptions and briefing work for both seed companies.

## Task 9: Report, compare, memo + headless CLI (M3 part 4)

**Model tier:** standard. **Spec:** PROMPT §2 Phase 3, §13 (CLI + all tests listed there, incl. generality), PROMPT_UPDATE U8 (conditional strategy, assumption register, robustness ranking), U11 (sim output format).

- `src/engine/report/compare.ts`, `memo.ts`, `markdown.ts`, `index.ts` (`buildReport` per contract). Compare: KPI trajectories per path, path plausibility, "where it broke" markers, strengthening suggestions, robustness ranking by critical-risk worlds. Memo: Plans, Contingencies, Decision points, Risks, Signals to watch (tripwire table), assumption register, conditional strategy statement in the U8 form.
- `scripts/sim.ts`: `npm run sim -- --company thansen --country FI --industry auto-retail --rounds 10 --seed 42 [--policy first|worst] [--live] [--company-file path.json]` — automatic player (analyst's first move or keep plan; most-shared world, or critical-risk with `--policy worst`); prints a compact per-round table (round, move, chosen world + type, sim share, plausibility, path plausibility, revenue, EBIT, cash, share, opportunities, top mechanism); writes `out/sim-<seed>.json` and `out/memo-<seed>.md`. Exits non-zero on error.
- Tests: `tests/report.test.ts`, `tests/sim.test.ts` (run the sim function in-process for 3 rounds for Thansen and for the second company — generality, no code changes), and `tests/engine-purity.test.ts` (the grep from Global Constraints over `src/engine` returns nothing).
- Mark M3 done in PROGRESS.md when `npm run sim -- --rounds 10` works.

## Task 10: API + local dev + browser fallback client (M4)

**Model tier:** standard. **Spec:** PROMPT §11 (+ U11 changes), §3 local dev, ReCon AGENTS §5.

- `src/api/router.ts` with all endpoints (zod-validated requests, `{error, details}` + proper status codes), `src/api/env.ts`, thin `functions/api/[[path]].ts`, Vite dev middleware in `vite.config.ts` (Node `IncomingMessage` → `Request` → `handleApi` → response), `src/app/api/client.ts` per contract with the in-browser fallback and a `mode` signal for the `MOCK · IN-BROWSER` badge.
- API smoke tests calling `handleApi` directly: catalog, game/new, entry-options, move/suggest, move/parse, round/run, round/more, round/choose, report, plus 400 on invalid input and a companyJson upload path.
- README: local dev and Cloudflare Pages deploy (build `npm run build`, output `dist`, env vars).

## Task 11: Frontend foundation — design system, shell, Start, Briefing, Entry setup (M5 part 1)

**Model tier:** frontend (fable). **Spec:** PROMPT §2 Phase 0–1, §12 (all), PROMPT_UPDATE U1 (World State 0 inspector, provenance tags `FACT`/`USER`/`INFERRED`/`ASSUMED`, strategic question input), U3 (optional Blue/Red/Green/White cell labels).

- Design tokens (`src/app/styles/tokens.css`), fonts via @fontsource, the faint 12-column grid background with coordinates, primitives (panel, micro-label, mono number with tabular figures, provenance/confidence tag, button, option selector, tooltip with source/assumption), app state (React context + reducer; game tree in `localStorage` key `recon.game.v1`), header with `PATH PLAUSIBILITY (UNCALIBRATED)` readout and the mock badge.
- Screens: Start (company/country/industry pick, upload JSON entry point can be a disabled stub until Task 13, confidence labels), Briefing (World State 0 inspector), Entry setup (5 decisions with presets + custom text, collapsible editable defaults & assumptions, live year-1 capex/cash preview from the engine's state model, "Commit entry move").
- Use the `impeccable` skill for design decisions. Verify with Playwright screenshots at 1440×900 and 1280×800 against `npm run dev`; fix what looks generic.

## Task 12: War room loop (M5 part 2)

**Model tier:** frontend (fable). **Spec:** PROMPT §2 Phase 2, §12 (motion, signature elements, War room layout), PROMPT_UPDATE U2, U4 (world cards, distribution strip, "Generate more futures"), U5 ("Why?" causal timeline panel), U6 (tree minimap with decision vs outcome edges, jump back and branch), U11 UI list.

- Left: world state KPIs with ticking numbers + sparklines, footprint per city, market shares bar. Centre: Atenos step stepper (Choose move → Actors react → Update world → Company responds → Next round) with decision board (suggested moves across postures, keep plan, custom move text → parse → "I understood this as…" confirm/edit, required assumptions), agent network animation replayed from `agentTrace` (radial layout, pulses, travelling dots on edges, waves, skip button), world cards (Baseline / Critical Risk / Discovery tags, SIM SHARE, plausibility, "Why?" causal timeline, KPI preview, distribution strip), Mechanisms panel (chain diagrams). Right: opportunities & threats (select → prefill move), event ticker, tripwires. Bottom: timeline rail with markers, tree minimap (click node → jump/branch). Buttons: "Worst plausible" (shortcut to critical-risk world), "Generate more futures", "Back to node…", "Compare & report".
- Loading/empty/error states with mono skeletons (`RUNNING WAVE 2 · 4 AGENTS`). `prefers-reduced-motion` respected.
- Verify the full loop in the browser via Playwright (3+ rounds, one branch back) and screenshot at 1440×900.

## Task 13: Compare & Report UI, custom move polish, company JSON upload (M6)

**Model tier:** frontend (fable). **Spec:** PROMPT §2 Phase 3, §12 screen 5, §5.3 upload path, PROMPT_UPDATE U6 counterfactual "what this decision changed", U8 memo, U10 acceptance checklist.

- Compare & Report screen: select 2–4 leaves, KPI small multiples, path plausibility, "where it broke" markers, strengthening suggestions, robustness ranking, "what this decision changed"; memo sections incl. tripwire table, assumption register, conditional strategy; Export Markdown/JSON downloads.
- Company JSON upload (paste/drag, zod-validated with readable errors) on the Start screen, working end-to-end with the uploaded company in every API call (`context.companyJson`).
- Walk the U10 checklist 1–10 in Playwright and record the result in PROGRESS.md.

## Task 14: Polish, docs, demo script, final verification (M7)

**Model tier:** standard. **Spec:** PROMPT §14 M7, §15 quality bar, ReCon AGENTS §5.

- README: how to run, deploy to Cloudflare Pages, env vars, how to add packs, Mermaid architecture diagram, product philosophy line. `docs/demo-script.md`: the 3-minute click path for the pitch (Thansen → Finland). Fix any remaining empty/loading/error-state gaps found by a quick Playwright pass.
- Verify §15: `npm install && npm run build && npm test && npm run sim -- --rounds 10` from a clean checkout without keys; `dist/` served statically (e.g. `npx vite preview` briefly in background, or a tiny static server) runs the in-browser fallback; engine-purity grep clean. Set `STATUS: DONE` at the top of PROGRESS.md only if all of this passes.

## Task 15: Import Part 2 evidence (after their PR exists)

**Model tier:** standard. **Spec:** PART_1_BUILD.md step 4; PART_2_EVIDENCE.md (the evidence row shape).

Read `research/recon-finland/evidence.json` from Part 2's branch/PR (read-only — never edit `research/`), map verified values into the runtime packs preserving `source`, `asOf`, scope and provenance, keep unknowns as labelled assumptions, re-run `npm run schemas`, `npm test`, `npm run sim -- --rounds 10`, and note in PROGRESS.md which rows were imported and which were skipped and why.
