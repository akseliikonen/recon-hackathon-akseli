STATUS: DONE (demo scope of PROMPT_UPDATE_2)

## HANDOFF (last updated: 2026-11-28 23:30, branch akseli/sim-continue)

Live demo: https://akseliikonen.github.io/recon-hackathon-akseli/ (public) · https://claude.ai/artifact/UZLiPztDKNMBtaX1Ve4GA2 (Claude artifact) · see `DEMO.md`.
`PROMPT_UPDATE_2.md` is binding (team priority §7–15, §20–21). Plan: `docs/plans/pu2-execution.md`. Demo: `docs/demo-script.md`.

Done & working (mock mode, offline, in-browser):
- Round orchestrator `src/engine/orchestrator/` (stakeholder agents in waves → Director builds 5–8 distinct candidate futures → state model → AI Analyst selects ~3). No Monte Carlo / path probabilities in the demo path.
- Strategic Learning layer `src/engine/learning/` (belief state, exploration brief, 6-class knowledge-gap analysis, StrategicInsight, ordinal information-value selection + generic baseline, next question + experiments, feedback, §22 learning summary).
- Org fixture `data/org/thansen.json` (synthetic, labelled), profiles A and B differ in 2 of 3 selected worlds on the same candidate pool (tested).
- API: all endpoints wired + `/api/learning/{profiles,analyze,feedback}`.
- UI: War room (insights, world cards with "why this matters", causal chain, profile switch, controlled comparison, decision board, strategy tree, feedback) and Compare & learning summary (conditional plan, challenged assumptions, path KPIs, signals, export Markdown/JSON). No percentages shown.
- `npm test` (536), `npm run build`, `npm run sim -- --rounds 10`, `npm run learn`.

Not done (optional): live-LLM Analyst call (mock rules are used); Playwright tests in CI; code-splitting of the bundle.
How to verify: `npm ci && npm run typecheck && npm test && npm run build && npm run learn`.
Exact next step: rehearse `docs/demo-script.md`; optionally merge `akseli/sim-continue` into `main` via PR.

# Progress

- [x] M0: Scaffold (Vite React TS, functions, vitest, zod, scripts, docs)
- [x] M1: Domain + world + state model
  - [x] M1 part 1: types, zod schemas, config, RNG
  - [x] M1 part 2: world layer, state model, levers, feasibility, calibrator
- [x] M2: Data layer + seed data + JSON Schema export
- [x] M3: Agent team + orchestrator (mock) + `npm run sim`
- [x] M4: API
- [x] M5: UI core (War room per PROMPT_UPDATE_2)
- [x] M6: Compare and report UI (learning summary)
- [x] M7: Polish (README, demo script)
- [x] Evidence import (Part 2)
