## HANDOFF

The original repo integrates the simulation engine, model, agent team, data packs and the Start, Briefing and Entry Setup screens from build commit `4154e76`. The evidence and store-opening calibration through `22b7f52` are in the runtime packs. The [three-minute board rehearsal](demo/README.md) and [prepared first-year comparison](demo/finland-entry.md) are available offline. Source branches and their full history are available under [build-source branches](https://github.com/niilohelkearo/recon-hackathon/branches/all?query=build-source).

The report engine supports trajectory comparison, decision memos and Markdown export. The multi-round simulation CLI, war room and comparison screens are still in progress. The integrated API serves health, catalog, game creation and entry preview. Several round and report endpoints return HTTP 501 pending engine wiring. The earlier API snapshot and the pipeline and report work-in-progress snapshots are available on their respective source branches. The [build plan](docs/plans/recon-build-plan.md) tracks the remaining work.

Verify with `npm ci`, `npm run typecheck`, `npm test` and `npm run build`. The separate offline pilot in `experiments/finland_simulation_experiment.py` also runs from this checkout.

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
- [x] Evidence import (Part 2)
