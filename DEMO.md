# ReCon demo — where to open and play it

**For humans and AI agents:** this is the canonical place for the live demo links of the ReCon (Atenos challenge) prototype.

| What | Link | Notes |
| --- | --- | --- |
| **Public demo (anyone, no login)** | https://akseliikonen.github.io/recon-hackathon-akseli/ | Static build of branch `akseli/sim-continue`, runs fully in the browser (`MOCK · IN-BROWSER`). Fonts and Markdown/JSON export work. |
| Claude artifact (team, Claude login) | https://claude.ai/artifact/UZLiPztDKNMBtaX1Ve4GA2 | Same build inside Claude's side panel. Visible only to people it is shared with; system fonts; export buttons disabled by the viewer. |
| Source branch | https://github.com/niilohelkearo/recon-hackathon/tree/akseli/sim-continue | Engine, Strategic Learning layer, UI. |
| 3-minute demo script | [docs/demo-script.md](docs/demo-script.md) | Click path for the Sunday 15:00 pitch. |

## Run locally
```
git clone -b akseli/sim-continue https://github.com/niilohelkearo/recon-hackathon
cd recon-hackathon && npm ci && npm run dev     # app + API
npm run learn                                   # two-profile demo in the terminal (fallback)
```

## Redeploy the public demo
`npm run build`, then publish the `dist/` folder (relative paths, works from any sub-path) to the `gh-pages` branch of `akseliikonen/recon-hackathon-akseli`, or to Cloudflare Pages (build `npm run build`, output `dist`).

Product line: *Don't simulate more futures. Explore the futures that teach you the most.* Leadership records in the demo are synthetic and labelled as such.
