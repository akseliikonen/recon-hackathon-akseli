// Turns the Entry setup answers into the first Move (PROMPT §2 Phase 1: "confirming the setup = the first move").
import type { Assumption, EntryOptions, LeverAction, Move } from "../../engine/types";
import type { EntryDecisionId, EntryDraft } from "./types";

export interface EntryProgress {
  decided: number;
  total: number;
  /** Labels of required decisions that are still open. */
  missing: string[];
}

export function isDecided(draft: EntryDraft, id: EntryDecisionId): boolean {
  return (draft.selections[id]?.length ?? 0) > 0 || (draft.custom[id]?.trim().length ?? 0) > 0;
}

export function entryProgress(options: EntryOptions, draft: EntryDraft): EntryProgress {
  const required = options.decisions.filter((d) => d.required);
  const missing = required.filter((d) => !isDecided(draft, d.id)).map((d) => d.label);
  return { decided: required.length - missing.length, total: required.length, missing };
}

/**
 * Builds the entry move from whatever has been decided so far (the live preview
 * calls this with partial answers). Custom text contributes only once it has been
 * interpreted; its required assumptions travel with the move (U2).
 */
export function buildEntryMove(options: EntryOptions, draft: EntryDraft): Move {
  const actions: LeverAction[] = [];
  const assumptions: Assumption[] = [...(draft.defaults ?? options.defaults)];
  const titleParts: string[] = [];
  let hasCustom = false;

  for (const decision of options.decisions) {
    const chosen = decision.options.filter((o) => draft.selections[decision.id]?.includes(o.id));
    for (const option of chosen) {
      actions.push(...option.actions);
      if (option.assumptions) assumptions.push(...option.assumptions);
    }
    if (chosen.length > 0 && (decision.id === "entry_mode" || decision.id === "footprint" || decision.id === "positioning")) {
      titleParts.push(chosen.map((o) => o.label).join(" + "));
    }
    if (decision.id === "footprint" && draft.cities.length > 0) {
      actions.push({ lever: "location", action: "select_cities", params: { cities: draft.cities }, timing: "now" });
    }
    const text = draft.custom[decision.id]?.trim();
    if (text) {
      hasCustom = true;
      const parsed = draft.parsed[decision.id];
      if (parsed && parsed.text === text) {
        actions.push(...parsed.move.actions);
        assumptions.push(...parsed.requiredAssumptions);
      } else {
        // Not interpreted yet: keep the intent visible instead of dropping it.
        actions.push({ lever: "operations", action: "custom", params: { note: text, decision: decision.id }, timing: "now" });
      }
      if (chosen.length === 0 && (decision.id === "entry_mode" || decision.id === "footprint" || decision.id === "positioning")) {
        titleParts.push(text.length > 28 ? `${text.slice(0, 27)}…` : text);
      }
    }
  }

  const seen = new Set<string>();
  const unique = assumptions.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));

  return {
    id: "move-entry",
    title: titleParts.length > 0 ? `Entry: ${titleParts.join(" · ")}` : "Entry move",
    posture: "attack",
    actions,
    rationale: "First entry decisions made by the leadership team on Entry setup.",
    source: hasCustom ? "player_custom" : "player_edited",
    assumptions: unique,
  };
}
