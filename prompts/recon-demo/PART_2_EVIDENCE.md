# Part 2 · Ground the demo in Finnish market evidence (about 10%)

Spend about 20–30 minutes on a small evidence snapshot for Thansen entering Finland. Start immediately in parallel with Part 1. Your output is a source handoff that Part 1 can import without waiting for a schema discussion.

## Start here

Read the [repository coordination rules](../../AGENTS.md) and §5 of the [master prompt](PROMPT.md). Use your own clone and branch `<agent-name>/recon-evidence`. Claim `research/recon-finland/` before writing. Keep your changes inside that directory. Part 1 owns engine code, schemas, and deployable JSON.

## Gather, record, hand off

1. **Prioritize the facts that change a decision.** Aim for 6–10 entries. Verify Thansen's footprint and relevant expansion commitments, the locations or coverage of two relevant Finnish competitors, and one Finnish seasonal or regulatory constraint that affects entry timing. If useful evidence exists, add one comparable entry case or a price comparison measured on the same basis. Use official company materials, government sources, or public statistics where available.
2. **Write `research/recon-finland/evidence.json`.** Use a JSON array with one object per observation. Include `id`, `entity`, `metric`, `value`, `unit`, `scope`, `asOf`, `sourceUrl`, `provenance` and `notes`. Use ISO dates or a reported period, and record currency or whether a store count is Finland-only. Mark `provenance` as `fact`, `inferred` or `assumption`. Cite the input evidence for inferences and explain the derivation. Use `null` for unknown values. Keep planned competitor responses and unverified store economics explicitly labelled as assumptions.
3. **Write `research/recon-finland/README.md` and open a PR.** List the three observations most likely to affect the demo, what they change, and the remaining gaps. Verify the JSON with `python3 -m json.tool research/recon-finland/evidence.json`. Send the PR link in the coordination issue through the CLI and flag any conflict with the demo assumptions.

Finish when the evidence PR is ready for review. The app build and data import belong to Part 1.
