STATUS: DONE (demo scope of PROMPT_UPDATE_2)

## HANDOFF (last updated: 2026-11-29 01:45, branch akseli/sim-continue)

Live demo: https://akseliikonen.github.io/recon-hackathon-akseli/ (public) · https://claude.ai/artifact/UZLiPztDKNMBtaX1Ve4GA2 (Claude artifact) · see `DEMO.md`.
Binding: `PROMPT_UPDATE_4.md` (extreme simplicity: options → possible futures; no numbers; `src/app/screens/Simple.tsx` is the main view, `Explore.tsx` kept unused) > `PROMPT_UPDATE_3.md` (radical simplification) > `PROMPT_UPDATE_2.md` > `PROMPT_UPDATE.md` > `PROMPT.md`. Pre-simplification UI is recoverable at git tag `pre-pu3-ui`.

PROMPT_UPDATE_3 done:
- Strategic Setup (`src/app/screens/Setup.tsx`): Thansen, organisational knowledge, strategic question, one button; data sources and "Advanced setup" (old Start) behind details.
- One continuous exploration view (`src/app/screens/Explore.tsx`, route `#/war-room`): the strategy tree is the main navigation (World State nodes, Decision nodes, possible futures; unentered futures are dashed and materialise when entered). Right side shows the selected World State (external / internal / leadership understanding; for later worlds: what happened, how we got here as a flow, what changed, what to learn, what next), a Decision (3 futures immediately + one primary Analyst insight + compact feedback; more insights and selection rationale behind details) or a possible future (preview + "Enter this world").
- Initial decision: prepared plan from the org fixture (`preparedPlans`), structured builder (old entry screen, now runs immediately), or free text. Later decisions: Analyst question + ~3 actions with purposes + custom text + continue without intervention. No intermediate confirm screen; 3-step progress text.
- Engine: plain-language world titles from the main mechanism, one-line consequences, insight headlines, selection prefers different main lessons (§13) and orders futures by the team's learning value; profiles A/B show different first futures and insights on the same candidate pool.
- Shell: no grid/phase rail/technical status bar on leadership views; disclosure line at the bottom.
Known shortcuts: with seed 42 the candidate pool has three main mechanisms, so A and B see the same three futures in a different order with different explanations (the honest result of §13 diversity). Longer-term projections are used by the Analyst but not shown in the UI. The old War room screen file remains unused (`WarRoom.tsx`, exported constants still used).
How to verify: `npm ci && npm run typecheck && npm test && npm run build && npm run learn`.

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
