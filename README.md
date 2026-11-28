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

## ReCon War Game prototype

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
