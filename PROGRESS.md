## HANDOFF (last updated: 2026-11-28 23:10, branch akseli/sim-continue)

Continued from Niilo's build by Akseli's Claude session (no push access: delivered as a patch). `PROMPT_UPDATE_2.md` (team doc, verbatim) now has precedence over PROMPT_UPDATE.md; team priority §7–15 and §20–21. Plan: `docs/plans/pu2-execution.md`.

Done & working:
- Round orchestrator `src/engine/orchestrator/` (stakeholder agents in waves → Director builds 5–8 distinct candidate futures → state model applies them → AI Analyst selects ~3). No Monte Carlo needed in the demo path (a small seeded construction of 60 draws is only used to build candidates).
- Strategic Learning layer `src/engine/learning/`: Leadership Belief State, exploration brief, knowledge-gap classification (6 classes), StrategicInsight objects, ordinal information-value selection + generic baseline, next question + experiments, session feedback (`applyFeedback`).
- Org knowledge fixture `data/org/thansen.json` (synthetic, labelled) with leadership profiles A and B.
- All API endpoints wired (no 501s) + `/api/learning/{profiles,analyze,feedback}`.
- UI: the real engine runs in the browser (`src/app/api/real.ts`; fake API no longer used). New War room screen: leadership context, Strategic Insights (prominent) with feedback buttons, 3 world cards with "Why this matters to your leadership team", causal chain, profile switch A/B, controlled comparison vs generic baseline, decision board (suggested moves, next-question experiments, free text), strategy tree with back-navigation. Path probability removed from the header.
- `npm run sim -- --rounds 10`, `npm run learn` (two-profile demo), `npm test` (536 passing), `npm run build`.

In progress / not started: Compare & report screen is still the old placeholder (engine `buildReport` + `/api/report` work). Live-LLM Analyst call not implemented (mock Analyst is deterministic rules). Demo script for the pitch.
Known shortcuts: profile A and B differ in 1–2 of 3 picks with seed 42 (and in insights/explanations); candidate themes come from reaction types, effect paths and 4-quarter horizon KPIs.
How to verify: `npm ci && npm run typecheck && npm test && npm run build && npm run sim -- --rounds 10 && npm run learn`.
Exact next step: build the Compare & report screen on `/api/report` with the §22 learning summary (insights, challenged assumptions, next investigations).

# Progress

- [x] M0: Scaffold (Vite React TS, functions, vitest, zod, scripts, docs)
- [x] M1: Domain + world + state model
  - [x] M1 part 1: types, zod schemas, config, RNG
  - [x] M1 part 2: world layer, state model, levers, feasibility, calibrator
- [x] M2: Data layer + seed data + JSON Schema export
- [x] M3: Agent team + orchestrator (mock) + `npm run sim`
- [x] M4: API
- [x] M5: UI core (War room per PROMPT_UPDATE_2)
- [ ] M6: Compare and report UI
- [ ] M7: Polish
- [x] Evidence import (Part 2)
