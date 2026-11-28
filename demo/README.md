# Three-minute board rehearsal

Open [the prepared Finland entry comparison](finland-entry.md). It contains the backend’s output for two launches with the same opening cash, timing and online channel. You can present the saved page offline.

| Time | Show | Ask the board |
| --- | --- | --- |
| 0:00–0:30 | The two options at the top of the comparison | Should Thansen sign both Finnish leases now or start with Vaasa? |
| 0:30–1:15 | Opening investment, operating result and quarterly cash | How much cash are we prepared to put at risk before either store starts trading? |
| 1:15–1:55 | The competitor, customer, landlord and regulator response options | Which response would change the second-store decision? What would we observe first? |
| 1:55–2:30 | The proposed €9 million reserve and the quarterly low for each plan | Which plan survives this board constraint? Would we change that answer for stronger contracted demand? |
| 2:30–3:00 | The linked Puuilo opening benchmark and the assumptions under the table | Who will verify site costs, supplier terms and available cash before the next commitment? |

The financial table uses the production entry-preview calculation. The stakeholder examples use seeded mock agents. The preview holds actor behaviour constant, so the examples can open a discussion about downside risk without attributing financial effects to reactions that have yet to occur.

## Reproduce the figures

Use a checkout containing the build and installed dependencies. Run from the repository root. No server, account or model key is required.

```sh
npm ci
npx --no-install tsx demo/rehearse.ts
```

To refresh the prepared page after pack or model changes, run the generator to a temporary file and replace the snapshot after it succeeds.

```sh
npx --no-install tsx demo/rehearse.ts > demo/finland-entry.tmp && mv demo/finland-entry.tmp demo/finland-entry.md
```
