// Report builder. (PROMPT §2 Phase 3; interface contract: buildReport(tree, leafIds, gameCtx))
import type { GameContext, GameTree, Memo } from "../types";
import { ReportDetailSchema, type ReportDetail } from "../schemas/report";
import { buildCompare } from "./compare";
import { HONESTY_NOTES, renderMarkdown } from "./markdown";
import { buildMemo } from "./memo";
import { getNode } from "../world/tree";

export { buildCompare, analyzePath, rankPaths, PLAUSIBILITY_LABEL } from "./compare";
export type { CompareResult, PathAnalysis } from "./compare";
export { buildMemo, collectSignals, conditionalStrategy } from "./memo";
export { renderMarkdown, MEMO_SECTIONS, HONESTY_NOTES } from "./markdown";
export type { ReportDetail } from "../schemas/report";

/** Optional injected agents. A later task wires the real Scribe/memo writer; tests use a stand-in. */
export interface ReportDeps {
  agents?: {
    /**
     * Polishes the memo text. Receives the deterministic memo and returns a replacement (or undefined to keep it).
     * It may only reword: the structure is re-validated, ids and numbers come from the deterministic draft.
     */
    writeMemo?: (draft: Memo, ctx: GameContext) => Memo | undefined | Promise<Memo | undefined>;
  };
}

function assemble(tree: GameTree, leafIds: string[], ctx: GameContext, memoOverride?: Memo): ReportDetail {
  if (leafIds.length === 0) throw new Error("buildReport needs at least one leaf id");
  const { compare, analyses } = buildCompare(tree, leafIds, ctx);
  const memo = memoOverride ?? buildMemo(tree, analyses, compare, ctx);
  const notes = [...HONESTY_NOTES];
  const question = getNode(tree, analyses[0].leafId).state.meta.strategicQuestion;
  const draft = { compare, memo, notes };
  return { ...draft, markdown: renderMarkdown(draft, ctx, question) };
}

/** Deterministic report: compare + memo + Markdown. Throws on unknown leaf ids or an empty list. */
export function buildReport(tree: GameTree, leafIds: string[], ctx: GameContext): ReportDetail {
  return assemble(tree, leafIds, ctx);
}

/**
 * Same as buildReport, then lets `deps.agents.writeMemo` polish the memo. A polished memo that fails
 * validation or drops a section falls back to the deterministic one.
 */
export async function buildReportWithAgents(tree: GameTree, leafIds: string[], ctx: GameContext, deps: ReportDeps = {}): Promise<ReportDetail> {
  const base = assemble(tree, leafIds, ctx);
  const write = deps.agents?.writeMemo;
  if (!write) return base;
  try {
    const polished = await write(structuredClone(base.memo), ctx);
    if (!polished) return base;
    const candidate = assemble(tree, leafIds, ctx, polished);
    return ReportDetailSchema.safeParse(candidate).success && polished.conditionalStrategy.trim() ? candidate : base;
  } catch {
    return base;
  }
}
