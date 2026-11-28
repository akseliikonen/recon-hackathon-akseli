## HANDOFF (last updated: 2026-11-28 20:45 EET, branch ttaika/recon-build)
Done & working (merged, reviewed): M0 scaffold; M1 types/schemas/config/RNG, world layer (whitelist, effects reducer, clamps, temporary effects, visibility, consistency U7, conditions, tree, World State 0, opportunity engine), state model + levers + feasibility + calibrator; M2 data layer + seed packs (FI, auto-retail, Thansen, generic-nordic-b2b + industrial-supplies) + JSON Schemas + retriever; LLM layer (OpenRouter client, JSON repair, call budget). Engine barrel in src/engine/index.ts.
In progress (on side branches, pushed as backups): agent team (ttaika/t6b-agents), UI foundation review fixes (ttaika/t11-ui), war room UI (ttaika/t12-warroom), evidence import from Part 2 PR #5 (ttaika/t15-evidence), futures pipeline (ttaika/t7a-pipeline), branching core (ttaika/t8a-branching), report/memo (ttaika/t9-report), API router (ttaika/t10a-api).
Not started yet: round pipeline wiring with agents (T7b), analyst/scribe wiring (T8b), sim CLI, compare & report UI (T13), polish + demo script (T14).
Known bugs / shortcuts taken: router is still a stub on this branch; npm run sim not implemented yet; see DECISIONS.md and the per-task review notes.
How to verify current state: npm install && npm run build && npm test
Exact next step to resume: plan in docs/plans/recon-build-plan.md; merge the side branches above as their reviews pass, then T7b → sim CLI → UI wiring.

# Progress

- [x] M0: Scaffold (Vite React TS, functions, vitest, zod, scripts, docs)
- [x] M1: Domain + world + state model
  - [x] M1 part 1: types, zod schemas, config, RNG
  - [x] M1 part 2: world layer, state model, levers, feasibility, calibrator
- [x] M2: Data layer + seed data + JSON Schema export
- [ ] M3: Agent team + orchestrator (mock) + `npm run sim`
- [ ] M4: API
- [ ] M5: UI core
- [ ] M6: Compare and report UI
- [ ] M7: Polish
- [ ] Evidence import (Part 2)
