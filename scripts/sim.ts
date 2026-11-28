// Headless simulation (PROMPT §13, U11):
// npm run sim -- --company thansen --country FI --industry auto-retail --rounds 10 --seed 42 [--policy first|worst] [--live] [--company-file path.json] [--trajectories N]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import bundle from "../data/bundle";
import { createFileProviders, resolveContext } from "../src/engine/data";
import { createLlmClient } from "../src/engine/llm/client";
import { buildReport } from "../src/engine/report";
import { chooseWorld, entryOptions, newGame, runRound, suggestMoves } from "../src/engine/orchestrator";
import { getNode } from "../src/engine/world";
import type { GameContext, GameTree, Move, WorldState } from "../src/engine/types";

export interface SimOptions {
  company?: string;
  companyFile?: string;
  country: string;
  industry: string;
  rounds: number;
  seed: number | string;
  policy: "first" | "worst";
  live?: boolean;
  trajectories?: number;
  quiet?: boolean;
}

export interface SimRow {
  round: number;
  quarter: string;
  move: string;
  world: string;
  kind: string;
  simShare: number;
  plausibility: string;
  pathPlausibility: number;
  revenueQ: number;
  ebitQ: number;
  cash: number;
  share: number;
  opportunities: number;
  mechanism: string;
}

/** Entry move = the first preset of every key decision, combined (generic, pack-driven). */
export function defaultEntryMove(state: WorldState, game: GameContext): Move {
  const opts = entryOptions(state, game);
  const actions = opts.decisions.flatMap((d) => d.options[0]?.actions ?? []);
  return {
    id: "entry",
    title: `Entry: ${opts.decisions.map((d) => d.options[0]?.label).filter(Boolean).join(" · ")}`,
    posture: "attack",
    actions,
    rationale: "Default entry setup (first preset of each key decision)",
    source: "default",
    assumptions: opts.defaults,
  };
}

export async function runSim(o: SimOptions): Promise<{ rows: SimRow[]; tree: GameTree; memo: string; game: GameContext }> {
  const providers = createFileProviders(bundle);
  const companyJson = o.companyFile ? JSON.parse(readFileSync(o.companyFile, "utf8")) : undefined;
  const game = resolveContext({ companyId: o.company, companyJson, countryCode: o.country, industryId: o.industry }, providers);
  const env = o.live ? { LLM_MODE: "live", OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY, MODEL_FAST: process.env.MODEL_FAST, MODEL_SMART: process.env.MODEL_SMART } : {};
  const llm = createLlmClient(env);
  const deps = { llm, trajectories: o.trajectories };
  let { tree } = await newGame(game, o.seed, undefined, deps);
  const rows: SimRow[] = [];
  let move = defaultEntryMove(getNode(tree, tree.currentId).state, game);
  for (let r = 0; r < o.rounds; r++) {
    const node = getNode(tree, tree.currentId);
    const res = await runRound(node, move, game, deps);
    const pick = o.policy === "worst" ? res.worlds.find((w) => w.isCriticalRisk) ?? res.worlds[0] : [...res.worlds].sort((a, b) => b.simShare - a.simShare)[0];
    const nodeWithMech = { ...tree, nodes: { ...tree.nodes, [node.id]: { ...node, mechanisms: res.mechanisms } } };
    const ch = await chooseWorld(nodeWithMech, node.id, move, res.worlds, pick.id, game, deps);
    tree = ch.tree;
    const k = ch.childNode.state.company.kpis;
    rows.push({
      round: node.round,
      quarter: node.state.meta.quarterLabel,
      move: move.title,
      world: pick.title,
      kind: pick.kind,
      simShare: pick.simShare,
      plausibility: pick.plausibility,
      pathPlausibility: ch.childNode.pathPlausibility,
      revenueQ: k.revenueQ,
      ebitQ: k.ebitQ,
      cash: k.cash,
      share: k.marketSharePct,
      opportunities: ch.childNode.state.opportunities.length,
      mechanism: res.mechanisms[0]?.title ?? "-",
    });
    const next = ch.suggestedMoves[0] ?? (await suggestMoves(ch.childNode.state, game, deps)).moves[0];
    move = { ...next, id: `${next.id}-r${ch.childNode.round}` };
  }
  const report = buildReport(tree, [tree.currentId], game);
  return { rows, tree, memo: report.markdown, game };
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

const fmt = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : n.toFixed(1));
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n));

async function main() {
  const argv = process.argv.slice(2);
  const o: SimOptions = {
    company: arg(argv, "company") ?? (argv.includes("--company-file") ? undefined : "thansen"),
    companyFile: arg(argv, "company-file"),
    country: arg(argv, "country") ?? "FI",
    industry: arg(argv, "industry") ?? "auto-retail",
    rounds: Number(arg(argv, "rounds") ?? 10),
    seed: arg(argv, "seed") ?? 42,
    policy: arg(argv, "policy") === "worst" ? "worst" : "first",
    live: argv.includes("--live"),
    trajectories: arg(argv, "trajectories") ? Number(arg(argv, "trajectories")) : undefined,
  };
  const { rows, tree, memo } = await runSim(o);
  console.log(["RND", "QUARTER ", cut("MOVE", 28), cut("WORLD", 30), cut("TYPE", 13), "SIM%", "PLAUS ", "PATH%", "REVENUE", "EBIT", "CASH", "SHARE", "OPP", "TOP MECHANISM"].join("  "));
  for (const r of rows) {
    console.log([String(r.round).padStart(3), cut(r.quarter, 8), cut(r.move, 28), cut(r.world, 30), cut(r.kind, 13), String(Math.round(r.simShare * 100)).padStart(4), cut(r.plausibility, 6), (r.pathPlausibility * 100).toFixed(2).padStart(5), fmt(r.revenueQ).padStart(7), fmt(r.ebitQ).padStart(6), fmt(r.cash).padStart(6), r.share.toFixed(2).padStart(5), String(r.opportunities).padStart(3), r.mechanism].join("  "));
  }
  mkdirSync("out", { recursive: true });
  writeFileSync(`out/sim-${o.seed}.json`, JSON.stringify({ options: o, rows, tree }, null, 1));
  writeFileSync(`out/memo-${o.seed}.md`, memo);
  console.log(`\nWrote out/sim-${o.seed}.json and out/memo-${o.seed}.md (PATH% = path plausibility, uncalibrated)`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop() ?? "");
if (isMain) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.stack : e);
    process.exit(1);
  });
}
