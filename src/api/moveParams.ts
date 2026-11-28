// API-layer sanity limits for lever parameters. The engine clamps and warns, but a public endpoint
// must not even try to simulate "1e12 stores"; known numeric params get a range, unknown ones a
// finite/size bound. Numeric strings are checked too (the engine reads "3" as 3).
import type { Move } from "../engine/types";

type Range = readonly [min: number, max: number];

const COUNT: Range = [0, 500];
const TIME: Range = [0, 40];
const PCT: Range = [-100, 100];
const MONEY: Range = [0, 1e10];
const INDEX: Range = [0, 10];
const SMALL: Range = [-10, 10];
const ANY: Range = [-1e10, 1e10];

const RANGES: Record<string, Range> = {
  ...Object.fromEntries(["n", "stores", "count", "heads", "staff", "capacity"].map((k) => [k, COUNT])),
  ...Object.fromEntries(["quarters", "rounds", "durationRounds", "leadTimeQ", "leadTime"].map((k) => [k, TIME])),
  ...Object.fromEntries(["pct", "percent", "discountPct", "changePct", "gmPct", "points", "rentPct", "ratePct", "interestPct", "demandPct", "serviceGain"].map((k) => [k, PCT])),
  ...Object.fromEntries(["amount", "budget", "marketingQ", "spendQ", "spend", "cost", "costQ", "price", "financingQ", "feeQ", "capexEnvelope"].map((k) => [k, MONEY])),
  ...Object.fromEntries(["priceIndex", "index"].map((k) => [k, INDEX])),
  ...Object.fromEntries(["level", "serviceLevel", "delta", "relief", "loadRelief"].map((k) => [k, SMALL])),
  value: ANY,
};

function numeric(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

/** One readable line per out-of-range / non-finite lever parameter; [] when the move is sane. */
export function checkMoveParams(move: Pick<Move, "actions">, prefix = "move"): string[] {
  const issues: string[] = [];
  move.actions.forEach((a, i) => {
    for (const [key, raw] of Object.entries(a.params)) {
      const v = numeric(raw);
      if (v === undefined) {
        if (typeof raw === "number") issues.push(`${prefix}.actions[${i}].params.${key}: must be a finite number`);
        continue;
      }
      const [lo, hi] = Object.hasOwn(RANGES, key) ? RANGES[key] : ANY;
      if (!Number.isFinite(v) || v < lo || v > hi) {
        issues.push(`${prefix}.actions[${i}].params.${key}: must be between ${lo} and ${hi} (got ${String(raw)})`);
      }
    }
  });
  return issues;
}
