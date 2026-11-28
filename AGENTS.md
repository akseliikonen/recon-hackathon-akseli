# AGENTS.md — instructions for any AI coding agent working in this repo

**Your task: build the prototype described in `PROMPT.md` (repo root). Read `PROMPT.md` fully, then follow it.**
If `PROMPT_UPDATE.md` exists, read it too: it adds or overrides details of `PROMPT.md`.
If `PROGRESS.md` exists, read its `## HANDOFF` section first and continue from the exact next step. Don't start over.

The rules below take precedence over `PROMPT.md` where they conflict. They exist so the build never stalls while nobody is watching.

## 1. Never wait for a human
- Don't ask questions, request confirmation, or pause for approval. Decide, write the decision in `DECISIONS.md`, continue.
- Don't end your turn early with "should I continue?". Keep working through the milestones until `STATUS: DONE` or until you are cut off.

## 2. Never hang on a command
- **No interactive commands.** Don't use scaffolding CLIs that prompt (`npm create vite`, `npx create-*`, `npm init` without `-y`, `wrangler login`, `git commit` without `-m`). Create files by hand instead.
- **Don't start long-running processes** (`npm run dev`, `vite`, `wrangler pages dev`, watch modes) except briefly in the background with a timeout for a smoke check. Verify the work with commands that exit on their own: `npm run build`, `npm test -- --run`, `npm run sim -- --rounds 3`.
- Use non-interactive flags: `npm install --no-audit --no-fund`, `vitest run`, `CI=1`.
- If a command fails twice in the same way, don't loop on it. Work around it, note it in `PROGRESS.md` under "Known bugs / shortcuts taken", and move on.

## 3. Network may be missing
- First check whether the npm registry is reachable (`npm view zod version`, with a short timeout).
- **If npm works:** use the stack in `PROMPT.md`.
- **If npm does NOT work (offline sandbox):** don't stop. Use the zero-dependency fallback:
  - Engine in TypeScript or modern JS that runs with plain Node (`node --test` for tests; if TypeScript can't be compiled, use JS with JSDoc types).
  - Validation: small hand-written validators with the same shapes as the zod schemas in `PROMPT.md`.
  - Frontend: static `public/index.html` + ES modules + plain CSS, with no build step. Animations in CSS/Web Animations API.
  - Still write `package.json` with the intended dependencies (React, Vite, zod, framer-motion, vitest) and note in `PROGRESS.md` that `npm install` + a migration are needed once network is available.
- Never depend on network access at runtime or in tests. `LLM_MODE=mock` must cover everything.

## 4. Saving work (tokens or usage can run out at any moment)
- **If you can push** (`git push` works): commit + push to branch `sim-prototype` after every meaningful sub-step (at least every ~30 min), as `PROMPT.md` rule 0.8 says.
- **If you cannot push** (e.g. cloud sandbox without credentials): commit locally with `-m` after every sub-step. The human will create the PR from your result. Because your result is saved when your task ends, work in strict priority order (`PROMPT.md` section 14), so that whenever you stop, the most valuable parts exist and work.
- **Keep the repo green after every sub-step:** build passes, tests pass. Unfinished parts sit behind TODO stubs, not broken code.
- **Keep `PROGRESS.md` → `## HANDOFF` always current** (done / in progress / not started / known bugs / how to verify / exact next step). Update it in the same commit as the code.
- When you notice you are near a limit: stop starting new features, make it green, update HANDOFF, commit (and push if possible).

## 5. The frontend must also run as a static site (for previews)
- The frontend must work **without the backend functions**: if `/api/*` is unreachable (static hosting, e.g. GitHub Pages, a plain file server or a static preview), the app automatically falls back to running the engine **in the browser** in `LLM_MODE=mock`. The engine is pure TypeScript, so import it directly. Show a small `MOCK · IN-BROWSER` badge when this fallback is active.
- `npm run build` must produce a `dist/` that works when served as static files from any path (use a relative `base` in Vite, e.g. `base: './'`, and hash routing or no routing).

## 6. Priority if time is short
M0 → M1 → M2 → M3 (`npm run sim` works in mock mode) → M4 (API) → M5 (UI core) → M6 → M7. The backend first. A working, tested backend + a simple UI beats a half-finished fancy UI.
