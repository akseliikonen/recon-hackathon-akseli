// Round → calendar helpers. Deterministic: timestamps derive from the round, never the wall clock.
import type { Clock, IndustryPack, SeasonEntry, WorldMeta } from "../types";

type CalendarAnchor = Pick<WorldMeta, "startYear" | "startQuarter">;

/** Calendar year and quarter (1..4) of a round. */
export function quarterOf(anchor: CalendarAnchor, round: number): { year: number; quarter: 1 | 2 | 3 | 4 } {
  const idx = anchor.startQuarter - 1 + round;
  return { year: anchor.startYear + Math.floor(idx / 4), quarter: ((((idx % 4) + 4) % 4) + 1) as 1 | 2 | 3 | 4 };
}

/** e.g. "Q1 2027". */
export function quarterLabel(anchor: CalendarAnchor, round: number): string {
  const { year, quarter } = quarterOf(anchor, round);
  return `Q${quarter} ${year}`;
}

/** ISO timestamp of the first day of the round's quarter (UTC midnight). */
export function quarterStartIso(anchor: CalendarAnchor, round: number): string {
  const { year, quarter } = quarterOf(anchor, round);
  const month = String((quarter - 1) * 3 + 1).padStart(2, "0");
  return `${year}-${month}-01T00:00:00.000Z`;
}

/** Event timestamp: the injected clock if given, else derived from the round. */
export function eventTimestamp(anchor: CalendarAnchor, round: number, clock?: Clock): string {
  return clock ? clock.iso() : quarterStartIso(anchor, round);
}

/** Season calendar entry of the round's quarter (generic season ids from the industry pack). */
export function seasonFor(industry: Pick<IndustryPack, "seasonCalendar">, anchor: CalendarAnchor, round: number): SeasonEntry | undefined {
  const { quarter } = quarterOf(anchor, round);
  return industry.seasonCalendar.find((s) => s.quarter === quarter);
}
