// PROMPT_UPDATE_2 §22: final strategic learning summary for decision readiness. Qualitative only.
import type { GameTree, Memo } from "../types";
import type { LeadershipBeliefState, StrategicInsight } from "./schemas";

export interface SessionInsight extends StrategicInsight {
  nodeId: string;
  profileId: string;
}

export interface LearningSummary {
  headline: string;
  insights: { title: string; classification: string; whyItMatters: string; question: string }[];
  challengedAssumptions: { id: string; statement: string; byInsight: string }[];
  overlooked: string[];
  alternativesExplored: string[];
  unresolved: string[];
  conditions: string[];
  preventiveActions: string[];
  contingencies: string[];
  decisionPoints: string[];
  signals: string[];
  nextInvestigations: string[];
  conditionalPlan: string;
  markdown: string;
}

/** Drops fragments that quote synthetic percentages or path probabilities (§19.6). */
export function qualitativeOnly(text: string): string {
  return text
    .replace(/\s*\((?:[^()]*\d+(?:\.\d+)?\s?%[^()]*)\)/g, "")
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !/\d+(\.\d+)?\s?%|plausibility \(uncalibrated|probabilit/i.test(s))
    .join(" ")
    .trim();
}

const uniq = <T>(xs: T[]) => [...new Set(xs)];

export function buildLearningSummary(args: { tree: GameTree; insights: SessionInsight[]; belief?: LeadershipBeliefState; memo?: Memo; companyName: string }): LearningSummary {
  const { tree, insights, belief, memo, companyName } = args;
  const fb = new Map((belief?.exploredInsights ?? []).map((x) => [x.insightId, x.feedback]));
  // Insights leadership marked "already considered" drop to the end; the rest keep the Analyst's order.
  const ranked = uniq(insights.map((i) => i.id))
    .map((id) => insights.find((i) => i.id === id)!)
    .sort((a, b) => Number(fb.get(a.id) === "already_considered") - Number(fb.get(b.id) === "already_considered"));
  const top = ranked.filter((i) => i.classification !== "already_understood").slice(0, 5);
  const assumptions = belief?.assumptions ?? [];
  const challenged = uniq(top.flatMap((i) => i.challengedAssumptionIds.map((id) => `${id}|${i.title}`))).map((k) => {
    const [id, by] = k.split("|");
    return { id, statement: assumptions.find((a) => a.id === id)?.statement ?? id, byInsight: by };
  });
  const decisions = Object.values(tree.nodes).filter((n) => n.moveTaken).map((n) => n.moveTaken!.title);
  const unresolved = uniq([...(belief?.openQuestions ?? []).map((q) => q.text), ...top.filter((i) => fb.get(i.id) === "needs_investigation" || !fb.get(i.id)).map((i) => i.suggestedResearchQuestion)]);
  const conditional = qualitativeOnly(memo?.conditionalStrategy ?? "");
  const lead = top[0];
  const plan = lead
    ? `Proceed only while the conditions behind "${lead.title}" hold. If ${lead.signalsToWatch[0]?.toLowerCase() ?? "its early signal"} moves the wrong way, revisit the rollout and switch to the safer alternative explored in this session.${conditional ? ` ${conditional}` : ""}`
    : conditional || "No decision-changing insight emerged yet; explore another decision from the same world.";
  const s: Omit<LearningSummary, "markdown"> = {
    headline: `${companyName}: what this leadership team learned before deciding`,
    insights: top.map((i) => ({ title: i.title, classification: i.classification.replace(/_/g, " "), whyItMatters: i.leadershipContext, question: i.suggestedResearchQuestion })),
    challengedAssumptions: challenged,
    overlooked: top.filter((i) => i.classification === "potential_blind_spot" || i.classification === "new_opportunity").map((i) => `${i.title}: ${i.description}`),
    alternativesExplored: uniq(decisions),
    unresolved,
    conditions: uniq(top.map((i) => `${i.title} — ${i.decisionRelevance}`)),
    preventiveActions: uniq(top.flatMap((i) => i.potentialResponses)).slice(0, 8),
    contingencies: (memo?.contingencies ?? []).map((c) => qualitativeOnly(`${/^if\b/i.test(c.trigger) ? "" : "If "}${c.trigger}: ${c.response}`)).filter(Boolean).slice(0, 6),
    decisionPoints: (memo?.decisionPoints ?? []).map((d) => qualitativeOnly(d.question)).filter(Boolean).slice(0, 6),
    signals: uniq([...top.flatMap((i) => i.signalsToWatch), ...(memo?.signalsToWatch ?? []).map((t) => t.signal)]).slice(0, 10),
    nextInvestigations: uniq(top.map((i) => i.suggestedResearchQuestion)),
    conditionalPlan: plan,
  };
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : "- (none yet)");
  const markdown = [
    `# ${s.headline}`,
    "",
    "_Qualitative assessments from simulated developments and synthetic leadership records; not a forecast and not a guaranteed decision._",
    "",
    "## Conditional plan",
    s.conditionalPlan,
    "",
    "## Most important strategic insights",
    list(s.insights.map((i) => `**${i.title}** (${i.classification}). ${i.whyItMatters} Next question: ${i.question}`)),
    "",
    "## Assumptions challenged",
    list(s.challengedAssumptions.map((a) => `${a.id}: "${a.statement}" — challenged by: ${a.byInsight}`)),
    "",
    "## Previously overlooked risks and opportunities",
    list(s.overlooked),
    "",
    "## Strategic alternatives explored",
    list(s.alternativesExplored),
    "",
    "## Conditions under which strategies succeed or fail",
    list(s.conditions),
    "",
    "## Preventive actions",
    list(s.preventiveActions),
    "",
    "## Contingency plans",
    list(s.contingencies),
    "",
    "## Decision points",
    list(s.decisionPoints),
    "",
    "## Signals to watch",
    list(s.signals),
    "",
    "## Unresolved uncertainties and next investigations",
    list(uniq([...s.unresolved, ...s.nextInvestigations])),
    "",
  ].join("\n");
  return { ...s, markdown };
}
