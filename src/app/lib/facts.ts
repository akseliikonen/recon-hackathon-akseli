// Fact helpers: detect Fact-shaped values and count them by confidence / provenance (U1).
import type { Confidence, Fact, Provenance } from "../../engine/types";

export const CONFIDENCE_ORDER: Confidence[] = ["verified", "estimate", "assumption", "placeholder"];
export const PROVENANCE_ORDER: Provenance[] = ["fact", "user_provided", "inferred", "assumption"];

/** U1 mono tags. */
export const PROVENANCE_TAG: Record<Provenance, string> = {
  fact: "FACT",
  user_provided: "USER",
  inferred: "INFERRED",
  assumption: "ASSUMED",
};

export const PROVENANCE_HELP: Record<Provenance, string> = {
  fact: "Established and sourced",
  user_provided: "Entered by the company",
  inferred: "Concluded by an agent from other data",
  assumption: "Simulation assumption",
};

export const CONFIDENCE_HELP: Record<Confidence, string> = {
  verified: "Checked against a named source",
  estimate: "Reasoned estimate; expect a range",
  assumption: "Assumed; change it if you know better",
  placeholder: "Placeholder; replace before relying on it",
};

export function isFact(v: unknown): v is Fact<unknown> {
  return (
    typeof v === "object" &&
    v !== null &&
    "value" in v &&
    "confidence" in v &&
    "provenance" in v &&
    typeof (v as { confidence: unknown }).confidence === "string"
  );
}

export interface FactCounts {
  total: number;
  confidence: Record<Confidence, number>;
  provenance: Record<Provenance, number>;
}

export function emptyCounts(): FactCounts {
  return {
    total: 0,
    confidence: { verified: 0, estimate: 0, assumption: 0, placeholder: 0 },
    provenance: { fact: 0, user_provided: 0, inferred: 0, assumption: 0 },
  };
}

/** Walks any pack and counts every Fact in it. */
export function countFacts(root: unknown, into: FactCounts = emptyCounts()): FactCounts {
  if (Array.isArray(root)) {
    for (const item of root) countFacts(item, into);
    return into;
  }
  if (typeof root !== "object" || root === null) return into;
  if (isFact(root)) {
    into.total += 1;
    if (root.confidence in into.confidence) into.confidence[root.confidence] += 1;
    if (root.provenance in into.provenance) into.provenance[root.provenance] += 1;
    return into;
  }
  for (const value of Object.values(root)) countFacts(value, into);
  return into;
}

export function mergeCounts(...all: FactCounts[]): FactCounts {
  const out = emptyCounts();
  for (const c of all) {
    out.total += c.total;
    for (const k of CONFIDENCE_ORDER) out.confidence[k] += c.confidence[k];
    for (const k of PROVENANCE_ORDER) out.provenance[k] += c.provenance[k];
  }
  return out;
}
