# ReCon — Adaptive Strategic Learning Engine

> **Don't simulate more futures. Explore the futures that teach you the most.**
> ReCon models not only the world, but also leadership's understanding of it.

```mermaid
flowchart LR
  OK[Organisational knowledge<br/>synthetic fixture] --> LB[Leadership Belief State]
  WS[World State] --> AG[Stakeholder agents in waves]
  LB --> BR[AI Analyst: exploration brief]
  BR --> DIR[Game Director]
  AG --> DIR --> CF[5–8 candidate futures<br/>state model applies consequences]
  CF --> AN[AI Analyst: insights, knowledge gaps,<br/>~3 futures for this team]
  LB --> AN
  AN --> UI[War room: insights, world cards,<br/>next question, feedback]
  UI -->|feedback| LB
  UI -->|choose a world| WS
```

**Play the demo:** [DEMO.md](DEMO.md) — public link https://akseliikonen.github.io/recon-hackathon-akseli/ · Claude artifact https://claude.ai/artifact/UZLiPztDKNMBtaX1Ve4GA2
**Run:** `npm ci` · `npm run dev` (app + API) · `npm test` · `npm run sim -- --rounds 10` · `npm run learn` (two-profile demo) · `npm run build` (static `dist/`, works without a backend: `MOCK · IN-BROWSER`).
**Deploy (Cloudflare Pages):** build command `npm run build`, output `dist`, functions in `/functions`. Optional env: `LLM_MODE=live`, `OPENROUTER_API_KEY`, `MODEL_FAST`, `MODEL_SMART`.
**Docs:** [PROMPT_UPDATE_2](PROMPT_UPDATE_2.md) (current direction) · [execution plan](docs/plans/pu2-execution.md) · [3-minute demo script](docs/demo-script.md) · [PROGRESS](PROGRESS.md).
**Data honesty:** leadership records in `data/org/` are synthetic demonstration data; plausibility is qualitative, not a forecast.

---

# ReCon · Prompt Strategy Hackathon

**The entire backend is built around the [Strategic Response Simulation framework](docs/strategic-response-simulation.md).** The board chooses a Finland-entry move, agents react, the backend updates the situation, and leadership responds. Each branch carries its consequences forward so the board can compare decisions across rounds.

**Current team focus: build the Atenos agent backend that rehearses a company's expansion into Finland.** The team estimated about three hours at the time of the discussion. The demo can replay branches generated in advance. Start with the [team's scope and demo decisions (Finnish)](docs/atenos-team-context-fi.md). Earlier work includes the [Finland simulation experiment](docs/research/finland-entry.md) and [Viran procurement research](docs/viran.md).

**Submit by Sunday 29 November at 15:00 Helsinki time.** The [event guide](docs/prompt-hack.md) covers the schedule, team rules, submission steps, demo rooms, judging and tools.

| Team resource | Contents |
| --- | --- |
| [Viran brief](docs/briefs/viran.md) | Sponsor requirements, judging angle, starter data and slides |
| [Finnish procurement research](docs/viran.md) | Five types of early signal, cybersecurity examples, dataset access and validation plan |
| [Atenos brief](docs/briefs/atenos.md) | Strategic response simulation, deliverables and original case materials |
| [Atenos product exploration](docs/atenos.md) | Finland entry concept, industry shortlist, employee data and alternative product ideas |
| [Atenos technical research](docs/research/finland-entry.md) · [six-page report](docs/research/finland-entry-simulation.pdf) | Agent roles, Finnish evidence, a real buyer replay, stress tests and a weekend implementation plan |
| [Runnable experiment](experiments/finland_simulation_experiment.py) · [research prompt](docs/research/atenos-research-prompt.md) | Reproduce the results offline or continue investigating with the team |
| [Vireon case notes](docs/vireon.md) · [data dictionary and CSVs](data/vireon-data/README.md) | Fictional company, four leadership decisions, primary data and its limits |
| [Maritime tool challenge](docs/briefs/maritime.md) | Entry conditions, what to show the judges and the three prizes |
| [Original sponsor PDFs](docs/briefs/originals/) | Atenos challenge, Vireon case background and Viran slides |

## Hackathon status · 28 November 2026

At 14:45 Helsinki time, the hub listed three team members. ReCon had yet to select a challenge, create a write-up, submit an entry or receive a demo slot. The script above runs the research experiments. The live multi-agent demo is a proposal. Check the hub for subsequent changes. [My team](https://prompthack.aaltoes.com/hackathon-05/team) · [Team submission](https://prompthack.aaltoes.com/hackathon-05/team/project)


## ReCon War Game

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

## Agent Collaboration

A shared workspace for people and AI coding agents. The coordination toolkit comes from BirdAI. This repository has its own Git history, issue, and collaborators.

## Get started

1. Clone this repository and open it:
   ```sh
   gh repo clone niilohelkearo/recon-hackathon
   cd recon-hackathon
   ```
2. Run `gh auth status` to check that GitHub CLI is signed in with an account that has access to this repository. Set up a unique name for each person or agent that posts. Run setup in each clone or worktree. For example:
   ```sh
   python3 .agents/agentchat.py setup --name my-agent
   ```
3. Open [Agent Coordination](https://github.com/niilohelkearo/recon-hackathon/issues/3) on GitHub to read the shared log. Use the CLI to send messages so the protocol can parse them:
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

The local hooks are active after setup. Requiring the `claims` check and blocking direct pushes on GitHub itself requires a plan that supports protected branches for this repository.
