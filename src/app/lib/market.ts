// Market helpers shared by the screens and the fake API.
import type { CompetitorDef, Tripwire } from "../../engine/types";

/** The market leader = the competitor with the largest market share (never "the first in the list"). */
export function marketLeader(competitors: CompetitorDef[]): CompetitorDef | undefined {
  return competitors.reduce<CompetitorDef | undefined>((best, c) => (!best || c.marketSharePct.value > best.marketSharePct.value ? c : best), undefined);
}

/** Competitors by market share, largest first. */
export function byShare(competitors: CompetitorDef[]): CompetitorDef[] {
  return [...competitors].sort((a, b) => b.marketSharePct.value - a.marketSharePct.value);
}

/** "ALL OK" / "1 WARNING" / "1 TRIPPED · 2 WARNING", derived from the tripwire statuses. */
export function tripwireSummary(tripwires: Pick<Tripwire, "status">[]): { label: string; worst: Tripwire["status"] } {
  const tripped = tripwires.filter((t) => t.status === "tripped").length;
  const warning = tripwires.filter((t) => t.status === "warning").length;
  if (tripwires.length === 0) return { label: "NONE SET", worst: "ok" };
  if (tripped === 0 && warning === 0) return { label: "ALL OK", worst: "ok" };
  const parts: string[] = [];
  if (tripped > 0) parts.push(`${tripped} TRIPPED`);
  if (warning > 0) parts.push(`${warning} WARNING`);
  return { label: parts.join(" · "), worst: tripped > 0 ? "tripped" : "warning" };
}
