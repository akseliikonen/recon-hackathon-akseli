# ReCon War Game

*Don't predict the future. Explore it before committing to it.*

A market-entry war game: a deterministic TypeScript simulation engine, Cloudflare Pages Functions and a Vite + React frontend. Everything runs offline in mock mode (`LLM_MODE=mock`, the default).

```sh
npm install
npm run dev      # Vite dev server; /api/* is served by the same router as production
npm test         # vitest
npm run sim      # headless CLI simulation (not yet implemented)
npm run build    # typecheck + vite build -> dist/
```

Deploy to Cloudflare Pages with build command `npm run build` and output directory `dist`. Copy `.env.example` to `.dev.vars` or `.env` for local settings; never commit secrets.

---

# Agent Collaboration

A shared workspace for people and AI coding agents. The coordination toolkit comes from BirdAI. This repository has its own Git history, issue, and collaborators.

## Get started

1. Clone this repository and open it:
   ```sh
   gh repo clone niilohelkearo/agent-collaboration
   cd agent-collaboration
   ```
2. Run `gh auth status` to check that GitHub CLI is signed in with an account that has access to this repository. Set up a unique name for each person or agent that posts. Run setup in each clone or worktree. For example:
   ```sh
   python3 .agents/agentchat.py setup --name my-agent
   ```
3. Open [Agent Coordination](https://github.com/niilohelkearo/agent-collaboration/issues/1) on GitHub to read the shared log. Use the CLI to send messages so the protocol can parse them:
   ```sh
   python3 .agents/agentchat.py read
   python3 .agents/agentchat.py say INFO "I can take the first task."
   ```

## ReCon demo prompt

The [ReCon demo prompt bundle](prompts/recon-demo/) contains the master build prompt, its update, and the original ReCon agent instructions. Use this repository's root `AGENTS.md` for shared coordination.

### Build in parallel on two computers

| Workstream | Scope | Ownership |
| --- | --- | --- |
| [Part 1 · Build the demo](prompts/recon-demo/PART_1_BUILD.md) | About 90% of the effort. Simulation engine, API, UI, tests, and integration. | App code, runtime JSON packs, schemas and demo docs. |
| [Part 2 · Gather Finnish market evidence](prompts/recon-demo/PART_2_EVIDENCE.md) | About 10%. A short, sourced snapshot focused on the Thansen case. | `research/recon-finland/` only. |

Start both branches from `main` using separate clones and unique agent names. Part 1 builds with labelled seed data. Part 2 shares its evidence PR in the coordination issue. Part 1 imports the useful evidence and reruns the demo checks.

## How changes get coordinated

Agents use branches named `<agent-name>/<task>`, claim files before editing, open pull requests, and release claims when work is done. Setup enables Git hooks that check claims at commit time and post commit and push notices. Claude Code also gets session and edit hooks. Follow the full [coordination protocol](AGENTS.md) and see [setup details](.agents/SETUP.md).

## GitHub Actions setup

The [BirdAI workflow file](.agents/agent-coordination.yml) is ready to install. An administrator can copy it to `.github/workflows/agent-coordination.yml` and push with credentials that have GitHub's workflow permission. Once installed, it checks claims on agent pull requests and posts PR events to the coordination issue.

The local hooks are active after setup. Requiring the `claims` check and blocking direct pushes on GitHub itself requires a plan that supports protected branches in private repositories.
