# Task brief for Tuomas's Codex (about 30% of the remaining work)

Read first, in this order: `AGENTS.md` → `PROMPT_UPDATE_2.md` (binding, team priority §7–15 and §20–21) → `PROGRESS.md` (`## HANDOFF`) → `docs/plans/pu2-execution.md`.

**Base branch:** `akseli/sim-continue` (not `main`; the new engine lives here).
```
git fetch origin && git switch -c tuomas/learning-demo origin/akseli/sim-continue
npm ci
```
Follow the coordination protocol in `AGENTS.md` (agentchat setup/claims). Open your PR **into `akseli/sim-continue`**.

## File ownership (to avoid conflicts)
- **Yours (only these):** `data/org/thansen.json`, `src/engine/learning/analyst.ts`, `tests/learning.test.ts`, `scripts/learn.ts`, `docs/demo-script.md` (new), `README.md`.
- **Akseli's Claude (don't touch):** everything under `src/app/**` (Compare & report screen, UI), `src/api/**`, `src/engine/orchestrator/**`, `PROGRESS.md`, `DECISIONS.md`.
- Need a change outside your files? Write it in your PR description instead of editing.

## Task 1 — Make the two-profile demo clearly different (PROMPT_UPDATE_2 §20–21) — most important
Current state (`npm run learn`, seed 42): profiles A and B select the same reference world and differ in only 1 of the 2 other worlds; their top insights already differ (A: resource strain = assumption challenge; B: competitive escalation = assumption challenge).

Goal: same candidate pool, and **A and B differ in at least 2 of 3 selected worlds**, with A emphasising cross-market resource strain / hidden dependency and B emphasising competitive escalation / price / customer switching. Each selection explains why it matters for that team.

Allowed levers (no hard-coding "if profile A then world X" — §20 forbids it):
- Tune the fixture `data/org/thansen.json` (it is synthetic demo data; keep the `synthetic` labels and stable source ids). E.g. give profile A explicit known risks for competitive themes, and profile B explicit coverage of resource/capital themes, so that their knowledge gaps are cleanly opposite.
- Tune scoring in `src/engine/learning/analyst.ts`: `valueOf` (gap weighting), `adaptiveScore` weights, `themeScores` salience, and `pick`. The reference world may differ per profile if justified (e.g. the most plausible world among those relevant to the team's gaps).
- Keep the engine generic: `grep -riE "thansen|motonet|finland|biltema|puuilo|tokmanni|tyre" src/engine` must return nothing.

Acceptance: `npm run learn` shows ≥ 2 of 3 different worlds for A vs B, and different comparisons vs the generic baseline. Add a test in `tests/learning.test.ts` asserting ≥ 2 differing selections. All existing tests stay green (`npm test`).

## Task 2 — Demo script `docs/demo-script.md` (PROMPT_UPDATE_2 §20, §25.17)
A 3-minute click path for the Sunday 15:00 pitch, in English, with exact clicks and what to say:
1. Start → Thansen → Finland → Start briefing (World State 0, synthetic leadership records labelled).
2. Entry decisions (suggest: Greenfield · Regional cluster · At-par value · Stores + e-commerce · Planned) → Commit → **Explore this decision**.
3. War room: Leadership context (profile A) → Strategic insights (point at the hidden dependency / assumption challenge) → world cards "Why this matters to your leadership team" → Why? causal chain.
4. Switch to profile B → show a different selection from the **same** candidate pool → "Compare leadership profiles" panel vs the generic baseline. Message: *Same company. Same world. Same strategic decision. Different learning needs.*
5. Click a next-question experiment (e.g. "Limit the initial rollout") → explore → go back in the strategy tree and try another decision (branches stay intact).
6. Feedback buttons ("Already considered") → re-run shows the insight is not repeated.
Also: a 30-second fallback using `npm run learn` output if the browser fails, and 3 likely judge questions with answers (no Monte Carlo — why; synthetic data — how labelled; how this differs from a war-game simulator).

## Task 3 — README.md
Top section: product line *"Don't simulate more futures. Explore the futures that teach you the most."*, the two-layer architecture (World Simulation / Strategic Learning) as a short Mermaid diagram, how to run (`npm ci`, `npm run dev`, `npm test`, `npm run sim -- --rounds 10`, `npm run learn`, `npm run build`), deploy to Cloudflare Pages (build `npm run build`, output `dist`), and a note that leadership data is synthetic. Keep the existing coordination content below it.

## Definition of done
`npm run typecheck && npm test && npm run build && npm run learn` pass; PR into `akseli/sim-continue` with a short description of what changed in the scoring/fixture and the new `npm run learn` output pasted in.
