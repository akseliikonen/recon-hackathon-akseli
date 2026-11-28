# Part 1 · Build the working ReCon demo (about 90%)

Build the Thansen-in-Finland demo from end to end. Own code, runtime data packs, tests, and integration.

## Start here

Read the [repository coordination rules](../../AGENTS.md), the [master prompt](PROMPT.md), the [product update](PROMPT_UPDATE.md), and the [original ReCon build notes](AGENTS.md). The update takes precedence on product behavior. In this repository, use the root coordination rules for claims, branches, and pull requests. Work in your own clone on `<agent-name>/recon-build`. Claim paths before editing, and stage only your files. Share checkpoints through issue #1 using the coordination CLI.

## Order of work

1. **M0–M2 · Scaffold, model, and data.** Build the TypeScript engine, Zod schemas, world-state types, visibility filters, consistency checks, and file-based providers. Start with the existing prompt's clearly labelled seed assumptions. Own the deployable JSON in `data/countries/` and `data/companies/`, the generated schemas, and the retrieval logic. Continue using seed data while Part 2 gathers evidence.
2. **M3 · Prove the loop in the CLI.** Implement the mock agents and keyed OpenRouter mode. For a move, validate feasibility, collect stakeholder reactions in waves, apply seeded sampling and deterministic state updates, and show three useful futures by default. Carry effects and commitments forward through immutable branches. Test repeatability, counterfactuals, and cash, capacity, lead-time, and visibility constraints.
3. **M4–M7 · Make it demoable.** Ship the Cloudflare API and browser fallback. Build the React UI for briefing, moves, causal histories, branching and comparison. Generate the five Atenos outputs. Verify the mock CLI and static UI without API keys, and document the demo path.
4. **Import the evidence.** When Part 2 shares its PR, review the high-impact rows first and map the verified values into the corresponding runtime packs. Preserve sources, observation dates, scope and provenance. Keep unknowns as labelled assumptions. Validate the packs and rerun the mock flow after importing.

## Files and handoff

You own source code, configs, runtime packs, generated schemas, tests, `README.md`, `PROGRESS.md`, `DECISIONS.md`, and demo docs. Part 2 owns `research/recon-finland/`. Part 2 delivers `research/recon-finland/evidence.json` and `research/recon-finland/README.md` by PR. Link to that PR from your handoff if integration is pending.

The acceptance test is one end-to-end branching demo from World State 0 through alternative decisions and a comparison memo. Run the build, tests, and mock CLI before handing it off.
