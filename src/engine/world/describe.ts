// Human-readable effect descriptions (shared by effects.ts and visibility.ts).
import type { Effect } from "../types";

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** e.g. `company.kpis.priceIndex mul 0.95`. */
export function describeEffect(e: Effect): string {
  return `${e.path} ${e.op} ${typeof e.value === "number" ? round6(e.value) : JSON.stringify(e.value)}`;
}

/** e.g. `company.kpis.priceIndex mul 0.95 (Price match); …`. */
export function describeEffects(effects: readonly Effect[]): string {
  return effects.map((e) => `${describeEffect(e)} (${e.reason})`).join("; ");
}
