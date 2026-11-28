// Test-only effect applier (set/add/mul/push/remove on dot paths). The real reducer is
// src/engine/world/effects.ts (another task); this stands in for it through injection.
import type { ApplyEffectsFn } from "../../src/engine/model/levers";
import type { Effect, WorldState } from "../../src/engine/types";

export const testApplyEffects: ApplyEffectsFn = (state, effects) => {
  const next = structuredClone(state) as WorldState;
  const applied: Effect[] = [];
  const rejected: { effect: Effect; reason: string }[] = [];
  for (const e of effects) {
    const keys = e.path.split(".");
    let obj: Record<string, unknown> = next as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) {
      obj = obj?.[k] as Record<string, unknown>;
    }
    const last = keys[keys.length - 1];
    if (!obj || !(last in obj)) {
      rejected.push({ effect: e, reason: `unknown path ${e.path}` });
      continue;
    }
    const cur = obj[last];
    if (e.op === "set") obj[last] = e.value;
    else if (e.op === "add") obj[last] = (cur as number) + (e.value as number);
    else if (e.op === "mul") obj[last] = (cur as number) * (e.value as number);
    else if (e.op === "push") {
      const list = cur as string[];
      if (!list.includes(String(e.value))) list.push(String(e.value));
    } else if (e.op === "remove") obj[last] = (cur as string[]).filter((v) => v !== e.value);
    applied.push(e);
  }
  return { state: next, applied, rejected };
};

/** Reads a dot path from a state (tests only). */
export function readPath(state: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], state);
}
