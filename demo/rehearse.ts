// Generate the board's offline entry rehearsal with the same model, agent and pack code as the app.
import { strict as assert } from "node:assert";
import { createEngineFacade } from "../src/api/engine";
import { agentRng, createAgentRegistry, runAgent } from "../src/engine/agents";
import { createMockLlm } from "../src/engine/llm/mock";
import { applyMove, recomputeDerived } from "../src/engine/model";
import { applyEffects } from "../src/engine/world";
import type { Move } from "../src/engine/types";

const context = { companyId: "thansen", countryCode: "FI", industryId: "auto-retail" };
const engine = createEngineFacade({ LLM_MODE: "mock" });
const question = "Should Thansen open Tampere alongside Vaasa or commit to Vaasa first?";
const { tree, context: game } = await engine.newGame({ context, seed: 42, strategicQuestion: question });
const root = tree.nodes[tree.rootId];
const format = new Intl.NumberFormat("en-IE", { style: "currency", currency: game.industry.currency, maximumFractionDigits: 0 });
const money = (n: number) => format.format(n);
const tableCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const plans = [
  { id: "pilot", title: "Vaasa pilot", cities: ["vaasa"] },
  { id: "parallel", title: "Vaasa and Tampere together", cities: ["vaasa", "tampere"] },
];

const alternatives = await Promise.all(plans.map(async plan => {
  for (const city of plan.cities) assert(game.country.cities.some(c => c.id === city), "Unknown city " + city);
  const move: Move = {
    id: plan.id, title: plan.title, posture: "adapt", source: "player_custom",
    rationale: "Test how a second store changes cash exposure while keeping the online channel and other settings fixed.",
    actions: [
      { lever: "channel", action: "enable_channel", params: { channel: "ecommerce" }, timing: "now" },
      ...plan.cities.map(city => ({
        lever: "capacity" as const, action: "open_stores", params: { n: 1, city }, timing: "now" as const,
      })),
    ],
  };
  const preview = await engine.entryPreview({ context, state: root.state, move });
  assert.equal(preview.quarters.length, 4, "The board comparison requires four quarters per plan");
  assert.equal(preview.totals.storesEndYear1, plan.cities.length, "The requested stores should open within the rehearsal year");
  return { move, preview };
}));
const [pilot, parallel] = alternatives;
assert.equal(pilot.preview.totals.cashStart, parallel.preview.totals.cashStart);

const provisional = applyMove(root.state, parallel.move, game, {
  applyEffects: (state, effects, ctx, opts) => applyEffects(state, effects, ctx, { ...opts, recompute: recomputeDerived }),
}).state;
const registry = createAgentRegistry(game, provisional);
const actors = [
  game.industry.competitors.find(a => a.id === "motonet"),
  game.industry.customerSegments[0],
  game.industry.partnerTypes[0],
  game.country.stakeholders.find(a => a.type === "regulator"),
];
const reactions = await Promise.all(actors.map(async actor => {
  assert(actor, "Missing rehearsal stakeholder");
  const agent = registry.agentForActor(actor.id);
  assert(agent, "No agent assigned to " + actor.name);
  const result = await runAgent(agent, {
    game, state: provisional, move: parallel.move, nodeId: root.id, wave: 0, input: { actorIds: [actor.id] },
  }, createMockLlm(), agentRng(provisional, agent.id, 0, root.id));
  const response = result.output.reactions.find(r => r.actorId === actor.id);
  assert(response && response.options.length >= 2, "Expected alternative responses from " + actor.name);
  return { name: actor.name, options: response.options.map(o => o.title) };
}));

const p = pilot.preview.totals, t = parallel.preview.totals;
const capex = game.industry.levers.capexPerStore;
const cash = game.company.financials.cash;
const budget = game.company.entryDefaults.entryBudget;
const reserveFloor = 9_000_000; // Illustrative board decision, in the case currency.
const lines = [
  "# Thansen’s first year in Finland",
  "",
  question,
  "",
  "Both plans launch e-commerce at the same time. Only the initial store commitment changes. These are modelled quarterly results for a hypothetical entry.",
  "",
  "| First year | Vaasa pilot | Vaasa and Tampere together |",
  "| --- | ---: | ---: |",
  ...([
    ["Opening entry cash", money(p.cashStart), money(t.cashStart)],
    ["Opening investment", money(p.capexYear1), money(t.capexYear1)],
    ["Lowest quarter-end cash", money(p.cashLow), money(t.cashLow)],
    ["Year-end cash", money(p.cashEndYear1), money(t.cashEndYear1)],
    ["Revenue", money(p.revenueYear1), money(t.revenueYear1)],
    ["Operating result (EBIT)", money(p.ebitYear1), money(t.ebitYear1)],
    ["Peak home-market management load (1.00 = capacity)", p.peakHomeMarketStrain.toFixed(2), t.peakHomeMarketStrain.toFixed(2)],
  ].map(row => "| " + row.join(" | ") + " |")),
  "",
  "## When the cash leaves",
  "",
  "| Quarter | Pilot stores trading | Two-city stores trading | Pilot cash at close | Two-city cash at close |",
  "| --- | ---: | ---: | ---: | ---: |",
  ...pilot.preview.quarters.map((row, i) => {
    const other = parallel.preview.quarters[i];
    assert.equal(row.quarterLabel, other.quarterLabel);
    return "| " + [row.quarterLabel, row.storesOpen, other.storesOpen, money(row.cashEnd), money(other.cashEnd)].join(" | ") + " |";
  }),
  "",
  "## What the actors might do",
  "",
  "The seeded mock agents considered the two-city move. Each row lists alternatives from one actor. These reactions are separate from the financial preview, which holds actor behaviour fixed.",
  "",
  "| Actor | Example responses generated by its agent |",
  "| --- | --- |",
  ...reactions.map(r => "| " + tableCell(r.name) + " | " + r.options.map(tableCell).join(" / ") + " |"),
  "",
  "## What to establish before signing the second lease",
  "",
  "The second store adds " + money(t.capexYear1 - p.capexYear1) + " in modelled first-year opening investment. Ask finance to confirm available cash, supplier payment terms and the reserve needed for the Swedish rollout. Ask operations for a staffed opening schedule and signed site quotes.",
  "",
  "For discussion, suppose the board requires at least " + money(reserveFloor) + " at every quarter end. " + alternatives.map(a => a.move.title + (a.preview.totals.cashLow >= reserveFloor ? " clears" : " breaches") + " that floor").join(". ") + ". The board sets the actual floor.",
  "",
  "The simulation starts with " + money(p.cashStart) + " of entry cash. The company pack lists a " + money(budget.value) + " entry budget (" + budget.confidence + ") and " + money(cash.value) + " of group cash (" + cash.confidence + "). The cash table follows the entry operation. It uses " + money(capex.value) + " per opening (" + capex.confidence + "), including initial stock in a single charge. The research pack records the peer’s stock and fixed-investment figures separately.",
  "",
  ...(capex.source ? ["[Opening-investment source](" + capex.source + ") · [Evidence and geographical scope](../research/recon-finland/README.md)", ""] : []),
];
for (const { move, preview } of alternatives) {
  if (preview.warnings.length) lines.push("**" + move.title + " model warnings**", "", ...preview.warnings.map(w => "- " + w), "");
}
process.stdout.write(lines.join("\n").trimEnd() + "\n");
