// PROMPT_UPDATE_2 §20–§21 controlled demonstration:
// same company, world, decision and candidate pool; only the Leadership Belief State differs.
// npm run learn -- [--seed 42] [--json]
import bundle from "../data/bundle";
import { orgKnowledgeFor } from "../data/org";
import { createFileProviders, resolveContext } from "../src/engine/data";
import { createLlmClient } from "../src/engine/llm/client";
import { analyzeForProfile, newGame, runRound } from "../src/engine/orchestrator";
import { getNode } from "../src/engine/world";
import type { LearningResult } from "../src/engine/learning";
import { defaultEntryMove } from "./sim";

export async function runLearningDemo(seed: number | string = 42) {
  const game = resolveContext({ companyId: "thansen", countryCode: "FI", industryId: "auto-retail" }, createFileProviders(bundle));
  const org = orgKnowledgeFor("thansen")!;
  const deps = { llm: createLlmClient({}) };
  const { tree } = await newGame(game, seed, undefined, deps);
  const node = getNode(tree, tree.rootId);
  const move = defaultEntryMove(node.state, game);
  const round = await runRound(node, move, game, deps);
  const results: Record<string, LearningResult> = {};
  for (const p of org.profiles) results[p.id] = analyzeForProfile(round.candidates, round.reactionTree, node, move, game, p.belief);
  return { org, round, results, move, game, node };
}

async function main() {
  const seed = process.argv.includes("--seed") ? process.argv[process.argv.indexOf("--seed") + 1] : 42;
  const { org, round, results, move } = await runLearningDemo(seed);
  if (process.argv.includes("--json")) return console.log(JSON.stringify(results, null, 1));
  const title = (id: string) => round.candidates.find((w) => w.id === id)?.title ?? id;
  console.log(`Decision: ${move.title}`);
  console.log(`Candidate pool (${round.candidates.length}, shared by all profiles):`);
  for (const c of results[org.profiles[0].id].candidates) console.log(`  - ${c.title}  [${c.themes.join(", ")}] plausibility ${c.plausibility}, impact ${c.impact}`);
  const first = results[org.profiles[0].id];
  console.log(`\nGeneric baseline selection: ${first.baseline.map((b) => title(b.worldId)).join(" | ")}`);
  for (const p of org.profiles) {
    const r = results[p.id];
    console.log(`\n=== ${p.name} ===`);
    console.log(`Brief: focus ${r.brief.focusThemes.join(", ")}; stress-test ${r.brief.assumptionsToStressTest.map((a) => a.assumptionId).join(", ") || "-"}`);
    for (const s of r.selection) console.log(`  [${s.role}] ${title(s.worldId)}\n      why: ${s.whyThisMatters}`);
    console.log(`  Top insights: ${r.insights.slice(0, 3).map((i) => `${i.title} (${i.classification})`).join(" | ")}`);
    console.log(`  vs baseline: ${r.comparison}`);
    console.log(`  Next question: ${r.nextQuestion.question}`);
  }
}

const isMain = process.argv[1]?.endsWith("learn.ts");
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
