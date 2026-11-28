## HANDOFF (last updated: M0 scaffold, last commit: "M0: scaffold")
Done & working: Vite + React + TS app shell (placeholder "ReCon War Game" page), vitest, zod and fonts installed, `/functions/api/[[path]].ts` Pages Function, stub API router (`GET /api/health`), Vite dev middleware serving `/api/*`, smoke test.
In progress (partially done): nothing.
Not started yet: M1 domain + world + state model, M2 data layer, M3 agents + orchestrator + sim, M4 API, M5 UI core, M6 compare/report UI, M7 polish, evidence import.
Known bugs / shortcuts taken: `src/api/router.ts` is a stub (Task 10 implements it). `npm run sim` and `npm run schemas` point at scripts that do not exist yet. `functions/` uses a local context type instead of `@cloudflare/workers-types` (the DOM lib in the shared tsconfig conflicts with it).
How to verify current state: `npm install && npm run build && npm test`
Exact next step to resume: start M1 (types.ts, schemas.ts, effects whitelist + reducer, state model) under `src/engine/`.

# Progress

- [x] M0: Scaffold (Vite React TS, functions, vitest, zod, scripts, docs)
- [ ] M1: Domain + world + state model
- [ ] M2: Data layer + seed data + JSON Schema export
- [ ] M3: Agent team + orchestrator (mock) + `npm run sim`
- [ ] M4: API
- [ ] M5: UI core
- [ ] M6: Compare and report UI
- [ ] M7: Polish
- [ ] Evidence import (Part 2)
