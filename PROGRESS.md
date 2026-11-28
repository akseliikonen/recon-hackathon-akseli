## HANDOFF (last updated: M1 part 1, last commit: "M1 part 1: domain types, zod schemas, config, seeded RNG")
Done & working: M0 scaffold. M1 part 1: `src/engine/schemas.ts` (zod 4 schemas split over `src/engine/schemas/*.ts`, header maps each to its spec section), `src/engine/types.ts` (z.infer types + GameContext, data/research provider interfaces, Clock, Env), `src/engine/config.ts` (`DEFAULTS`, `MODEL_DEFAULTS`, `readEnv`), `src/engine/rng.ts` (`createRng`, xmur3 + sfc32), `formatZodError`. Shared fictional fixtures in `tests/fixtures/` (company, country, industry pack, World State 0, move, future world, reaction tree, tree). Tests: schemas, rng, config.
In progress (partially done): nothing.
Not started yet: M1 part 2 (world layer: paths whitelist, effects reducer, clamps, temporary effects, conditions, visibility, consistency, tree utils; state model, levers, feasibility, calibrator), M2 data layer + seed data + JSON Schema export, M3 agents + orchestrator + sim, M4 API, M5 UI core, M6 compare/report UI, M7 polish, evidence import.
Known bugs / shortcuts taken: `src/api/router.ts` is a stub (Task 10 implements it). `npm run sim` and `npm run schemas` point at scripts that do not exist yet (all schemas already export cleanly with `z.toJSONSchema`, tested). `functions/` uses a local context type instead of `@cloudflare/workers-types`. `VisibleState` is not defined yet (the world layer owns it in `world/visibility.ts`).
How to verify current state: `npm install && npm run build && npm test`
Exact next step to resume: in parallel, against `src/engine/schemas` + `types`: seed data packs (`data/**`), world layer (`src/engine/world/`), state model (`src/engine/model/`), agent team (`src/engine/agents/`, `llm/`), UI. Interface summary: `.superpowers/sdd/recon-build-plan/task-2-report.md`.

# Progress

- [x] M0: Scaffold (Vite React TS, functions, vitest, zod, scripts, docs)
- [ ] M1: Domain + world + state model
  - [x] M1 part 1: types, zod schemas, config, RNG
  - [ ] M1 part 2: world layer, state model, levers, feasibility, calibrator
- [ ] M2: Data layer + seed data + JSON Schema export
- [ ] M3: Agent team + orchestrator (mock) + `npm run sim`
- [ ] M4: API
- [ ] M5: UI core
- [ ] M6: Compare and report UI
- [ ] M7: Polish
- [ ] Evidence import (Part 2)
