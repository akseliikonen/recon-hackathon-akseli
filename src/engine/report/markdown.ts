// Report part 3: Markdown export of the decision memo + comparison. (PROMPT §2 Phase 3)
//
// Pure string building. Honesty labels: plausibility is "uncalibrated", ranges where evidence is weak,
// the word "probability" is never used.
import type { GameContext } from "../types";
import type { ReportDetail } from "../schemas/report";
import { fmtNum, pct } from "./compare";

export const MEMO_SECTIONS = [
  "Conditional strategy",
  "Plans",
  "Compare paths",
  "What this decision changed",
  "Contingencies",
  "Decision points",
  "Risks",
  "Signals to watch",
  "Assumption register",
  "Method and honesty notes",
] as const;

const cell = (s: string | number | undefined) => String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const row = (cols: (string | number | undefined)[]) => `| ${cols.map(cell).join(" | ")} |`;
const table = (head: string[], rows: (string | number | undefined)[][]) =>
  [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const bullets = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- None.");

export const HONESTY_NOTES = [
  "PATH PLAUSIBILITY (UNCALIBRATED): the share of generated simulations that end on a path. It is a frequency within the simulation, not a calibrated forecast.",
  "Ranges are shown instead of single numbers where the evidence is weak: the low and high ends are the simulated share and the calibrator's estimate, or a +/-30% band when only the share exists.",
  "Robustness ranks paths by how they hold up in their critical-risk worlds (60% weight on the worst world, 40% on the mean), not by the average outcome. A path with no critical-risk world is marked untested.",
  "Signals marked 'derived' were computed from simulated mechanisms or the cash KPI; they are not yet verified against a real data source.",
  "Counterfactual statements compare paths that share a decision node. Surprise and macro draws are keyed to that node, not to the move, so differences between branches come from the decision and the reactions it triggers.",
];

export function renderMarkdown(report: Pick<ReportDetail, "compare" | "memo" | "notes">, ctx: GameContext, strategicQuestion?: string): string {
  const { compare, memo } = report;
  const out: string[] = [];
  out.push(`# Decision memo: ${ctx.company.identity.name} in ${ctx.country.name}`);
  if (strategicQuestion) out.push(`> Strategic question: ${strategicQuestion}`);
  out.push("_Plausibility figures are uncalibrated simulation frequencies, not forecasts. See the notes at the end._");

  out.push(`## ${MEMO_SECTIONS[0]}`, memo.conditionalStrategy);

  out.push(`## ${MEMO_SECTIONS[1]}`);
  for (const p of memo.plans) out.push(`### ${p.title}`, p.summary, bullets(p.actions));

  out.push(`## ${MEMO_SECTIONS[2]}`);
  out.push(
    table(
      ["Path", "Plausibility range (uncalibrated)", "Robustness (critical-risk worlds)", "Broke at", "Rank"],
      compare.paths.map((p) => [
        `${p.label}: ${p.title}`,
        `${pct(p.pathPlausibilityRange.low)} - ${pct(p.pathPlausibilityRange.high)}`,
        p.robustness !== undefined ? p.robustness.toFixed(2) : "untested",
        p.brokeAt ? `${p.breaks[0]?.quarterLabel ?? `round ${p.brokeAt.round}`}: ${p.brokeAt.reason}` : "no break found",
        compare.ranking.indexOf(p.leafId) + 1,
      ]),
    ),
  );
  for (const p of compare.paths) {
    out.push(`### KPI trajectory: ${p.label}`);
    out.push(
      table(
        ["Quarter", "Revenue/q", "EBIT/q", "Cash", "Stores open", "Market share %"],
        p.series.map((s) => [s.quarterLabel, fmtNum(s.kpis.revenueQ ?? 0), fmtNum(s.kpis.ebitQ ?? 0), fmtNum(s.kpis.cash ?? 0), s.kpis.storesOpen ?? 0, (s.kpis.marketSharePct ?? 0).toFixed(1)]),
      ),
    );
    if (p.breaks.length) out.push("**Where it broke**", bullets(p.breaks.map((b) => `${b.quarterLabel}: ${b.reason}`)));
    if (p.criticalWorlds.length) {
      out.push("**Critical-risk worlds**");
      out.push(table(["World", "Sim share (uncalibrated)", "Chosen", "Holds up (0-1)"], p.criticalWorlds.map((w) => [w.title, pct(w.simShare), w.chosen ? "yes" : "no", w.holdsUp.toFixed(2)])));
    }
    out.push("**How to strengthen**", bullets(p.strengthen));
  }

  out.push(`## ${MEMO_SECTIONS[3]}`, bullets(compare.whatChanged));

  out.push(`## ${MEMO_SECTIONS[4]}`, table(["Trigger", "Response"], memo.contingencies.map((c) => [c.trigger, c.response])));

  out.push(`## ${MEMO_SECTIONS[5]}`);
  out.push(memo.decisionPoints.length ? memo.decisionPoints.map((d) => `- **${d.question}** (round ${d.round}, node ${d.nodeId}): ${d.options.join(" / ")}`).join("\n") : "- None.");

  out.push(`## ${MEMO_SECTIONS[6]}`);
  out.push(table(["Severity", "Risk", "Description", "Confidence"], memo.risks.map((r) => [r.severity, r.title, r.description, r.confidence ?? "assumption"])));

  out.push(`## ${MEMO_SECTIONS[7]}`);
  out.push(table(["Signal", "Source", "Threshold", "Frequency", "Revisit decision", "Status"], memo.signalsToWatch.map((s) => [s.id.startsWith("derived-") ? `${s.signal} (derived)` : s.signal, s.source, s.threshold, s.frequency, s.revisitDecision, s.status])));

  out.push(`## ${MEMO_SECTIONS[8]}`);
  out.push(
    table(
      ["Assumption", "Owner", "Value", "Confidence", "Provenance", "Broke in simulations"],
      memo.assumptionRegister.map((a) => [a.text, a.owner, a.value === undefined ? "" : String(a.value), a.confidence, a.provenance, a.brokenIn?.length ? a.brokenIn.join(", ") : "none found"]),
    ),
  );

  out.push(`## ${MEMO_SECTIONS[9]}`, bullets(report.notes));
  return `${out.join("\n\n")}\n`;
}
