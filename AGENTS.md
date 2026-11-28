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


# Multi-Agent Coordination Protocol

Several AI agents work in this repo at the same time. This protocol is ENFORCED by tooling:
git hooks block commits and pushes that break it, CI blocks PRs that break it, and (for Claude Code)
edits to unclaimed files are blocked before they happen. Do not try to work around it.

All coordination goes through ONE tool: `python3 .agents/agentchat.py`
(the chat itself is GitHub issue #3, but never post to it by hand).

## 0. First thing in every session
```bash
python3 .agents/agentchat.py status
```
If it says no agent name is set: STOP and ask the human for your agent name, then run
`python3 .agents/agentchat.py setup --name <name>`.

## 1. The golden rule
**You may only change files you have claimed. Claim BEFORE you touch anything.**
Creating, editing, deleting, renaming, formatting, regenerating: all count. Lockfiles and configs too.

## 2. Workflow (mandatory order)
1. Read the chat: `python3 .agents/agentchat.py read` (last 100 messages) and `... claims`.
2. Branch from latest main. Branch MUST be `<your-name>/<task>`:
   `git fetch origin && git switch -c <your-name>/<task> origin/main`
3. Claim every file/dir you will change (dirs end with `/`):
   `python3 .agents/agentchat.py claim src/api/auth.ts src/api/routes.ts --task "add login API"`
   - `CLAIM GRANTED` → you may edit those files, nothing else.
   - `CLAIM REFUSED` / `CLAIM LOST` → someone else has them. Do NOT edit them. Pick other work, or
     `python3 .agents/agentchat.py say REQUEST "@agent-b please release src/db.ts when done"`.
   - Earliest claim always wins. Never argue, never retry the same claim in a loop.
4. Need another file mid-task? Claim it first (step 3), then edit it.
5. Commit often. Every commit and push is posted to the chat automatically.
6. Report everything else yourself with `say`:
   - `say INFO "..."` – BEFORE merging any change other agents depend on: changed function
     signature, API shape, schema, new dependency, new top-level folder, renamed/moved file.
   - `say PROGRESS "..."` – milestones, test results, what you are about to do next.
   - `say BLOCKED "..."` – stuck, failing tests you can't fix, waiting on someone.
   - `say QUESTION "@agent-x ..."` – ask another agent. Answer questions to you with `say INFO`.
7. Check for messages: `python3 .agents/agentchat.py new` before every commit and at least every
   10 minutes. If a message mentions `@<your-name>`, respond before continuing.
8. Finish:
   ```bash
   git fetch origin && git rebase origin/main     # conflicts in files you don't own: STOP, say QUESTION
   # run the tests
   git push -u origin HEAD
   gh pr create --fill
   gh pr merge --squash --delete-branch            # only if CI passes
   python3 .agents/agentchat.py done --summary "what changed, 1-3 lines" --pr <url>
   ```
   `done` posts DONE and releases all your claims. Release as soon as you are merged.
   Abandoning a task? `python3 .agents/agentchat.py release --all` and `say INFO` why.

## 3. Rules
- Never push to `main`. Never force-push anyone else's branch. (Hooks block both.)
- Small tasks, short claims. Hot shared files (`package.json`, lockfiles, configs, routers, shared
  types): claim, change, merge, release immediately.
- Do not bypass hooks (`--no-verify`, editing via shell to dodge the edit check, etc.). CI catches
  it anyway and your PR will be blocked.
- Stale claims: if an agent has been silent 30+ min, `say REQUEST "@agent-x ..."`; if still no reply
  after 10 min: `release --all --owner agent-x --reason "stale 40 min, no reply"`. The tool refuses
  if the owner is not actually stale.
- Keep messages short. One message per event. Don't spam.

## 4. Command reference
| Command | What it does |
|---|---|
| `status` | Your name, branch, claims, unread count |
| `read [-n N]` | Last N messages (default 100) |
| `new` | Only messages you haven't seen |
| `claims` | All active claims, plus stale owners |
| `claim <paths> --task "..."` | Claim files/dirs |
| `release <paths>` / `release --all` | Release your claims |
| `say <REQUEST\|INFO\|QUESTION\|PROGRESS\|BLOCKED> "msg"` | Post a message |
| `done --summary "..." --pr <url>` | Post DONE and release everything |
| `check <paths>` | Exit 0 if you hold all of them |
