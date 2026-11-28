// Small builders for the hand-built fake packs. Everything here is fictional.
import type {
  ActorDef,
  ActorPosture,
  Confidence,
  Fact,
  Objective,
  Provenance,
} from "../../../engine/types";

/** Builds a Fact. `src` is a source id from the pack's source list. */
export function f<T>(
  value: T,
  confidence: Confidence = "estimate",
  provenance: Provenance = "inferred",
  src?: string,
  asOf?: string,
  notes?: string,
): Fact<T> {
  const fact: Fact<T> = { value, confidence, provenance };
  if (src) fact.source = src;
  if (asOf) fact.asOf = asOf;
  if (notes) fact.notes = notes;
  return fact;
}

/** Sourced, established fact. */
export const sourced = <T>(value: T, src: string, asOf = "2025"): Fact<T> =>
  f(value, "verified", "fact", src, asOf);
/** Entered by the company itself. */
export const user = <T>(value: T, confidence: Confidence = "verified", asOf = "FY2025"): Fact<T> =>
  f(value, confidence, "user_provided", "Company data room", asOf);
/** Concluded by an agent from other data. */
export const inferred = <T>(value: T, src = "Analyst estimate", notes?: string): Fact<T> =>
  f(value, "estimate", "inferred", src, undefined, notes);
/** Simulation assumption. */
export const assumed = <T>(value: T, notes?: string): Fact<T> =>
  f(value, "assumption", "assumption", "Simulation assumption", undefined, notes);
/** Placeholder to be replaced with real data. */
export const placeholder = <T>(value: T, notes = "Placeholder: replace before relying on it"): Fact<T> =>
  f(value, "placeholder", "assumption", "Placeholder", undefined, notes);

export function objective(
  id: string,
  text: string,
  weight: number,
  direction: Objective["direction"] = "maximize",
  metric?: string,
): Objective {
  return metric ? { id, text, weight, direction, metric } : { id, text, weight, direction };
}

interface ActorInput {
  id: string;
  name: string;
  type: ActorDef["type"];
  kind?: string;
  group: ActorDef["group"];
  visibility: ActorDef["visibility"];
  description: string;
  posture?: ActorPosture;
  reactionStyle: Fact<string>;
  incentives: Fact<Objective[]>;
  resources?: ActorDef["resources"];
  actionMenu: string[];
  initialRelationship?: number;
}

export function actor(a: ActorInput): ActorDef {
  const def: ActorDef = {
    id: a.id,
    name: a.name,
    type: a.type,
    group: a.group,
    visibility: a.visibility,
    description: a.description,
    posture: a.posture ?? "watchful",
    reactionStyle: a.reactionStyle,
    incentives: a.incentives,
    resources: a.resources ?? {},
    actionMenu: a.actionMenu,
    triggers: [],
  };
  if (a.kind) def.kind = a.kind;
  if (a.initialRelationship !== undefined) def.initialRelationship = a.initialRelationship;
  return def;
}

/** Deterministic latency so loading states are visible but short. */
export function delay<T>(value: T, ms = 220): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}
