import type { ActorDef, Confidence, Fact, Provenance } from "../../src/engine/types";

/** Builds a Fact; defaults to a placeholder assumption (fixtures are fictional). */
export function fact<T>(value: T, confidence: Confidence = "placeholder", provenance: Provenance = "assumption"): Fact<T> {
  return { value, confidence, provenance, source: "test-fixture" };
}

/** Common ActorDef fields for fixtures. */
export function actorBase(
  id: string,
  name: string,
  type: ActorDef["type"],
  group: ActorDef["group"],
  visibility: ActorDef["visibility"],
  actionMenu: string[],
): ActorDef {
  return {
    id,
    name,
    type,
    group,
    visibility,
    description: `${name} (fictional test actor)`,
    posture: "watchful",
    reactionStyle: fact("reacts within one quarter to visible moves"),
    incentives: fact([{ id: `${id}-share`, text: "Protect market share", weight: 0.7, metric: "share", direction: "maintain" as const }]),
    resources: { cash: fact(5_000_000) },
    actionMenu,
    triggers: [],
  };
}
