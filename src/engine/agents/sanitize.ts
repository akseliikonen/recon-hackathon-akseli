// Scope + whitelist filter applied to every agent output (live and mock) before it reaches the
// reaction tree. applyEffects/validateProposal check again at application time; filtering here
// keeps out-of-scope effects out of the tree and records why.
import { ActorPostureSchema } from "../schemas";
import { checkPath, matchScope } from "../world/paths";
import type { Effect } from "../types";
import { COMPANY_ONLY_PATHS } from "./scopes";

export interface SanitizeOptions {
  scope: readonly string[];
  /** Actor played ($self). */
  self?: string;
  companyId: string;
  /** Company-side agents (internal departments) may write company-only paths. */
  companySide: boolean;
  agentId: string;
}

export interface SanitizeResult {
  kept: Effect[];
  rejected: { effect: Effect; reason: string }[];
}

const POSTURES = new Set<string>(ActorPostureSchema.options);

export function sanitizeEffects(effects: readonly Effect[], opts: SanitizeOptions): SanitizeResult {
  const kept: Effect[] = [];
  const rejected: { effect: Effect; reason: string }[] = [];
  const vars = { self: opts.self, companyId: opts.companyId };
  for (const e of effects) {
    const pc = checkPath(e.path, opts.scope, vars);
    if (!pc.ok) {
      rejected.push({ effect: e, reason: pc.reason });
      continue;
    }
    const path = pc.path;
    // Agents never write player-owned paths (company.strategy.*): leadership decisions only.
    if (pc.rule.owner === "player") {
      rejected.push({ effect: e, reason: `${path} is a leadership decision; agents can't change it` });
      continue;
    }
    if (!opts.companySide && (pc.rule.owner === "company" || COMPANY_ONLY_PATHS.some((p) => matchScope(p, path)))) {
      rejected.push({ effect: e, reason: `${path} is company-only; ${opts.self ?? opts.agentId} can't change it` });
      continue;
    }
    if (!pc.rule.ops.includes(e.op)) {
      rejected.push({ effect: e, reason: `op "${e.op}" not allowed on ${path}` });
      continue;
    }
    const numeric = pc.rule.kind === "number";
    if (numeric && (typeof e.value !== "number" || !Number.isFinite(e.value))) {
      rejected.push({ effect: e, reason: `${path} needs a finite number` });
      continue;
    }
    if (!numeric && typeof e.value !== "string") {
      rejected.push({ effect: e, reason: `${path} needs a string value` });
      continue;
    }
    if (pc.rule.kind === "posture" && !POSTURES.has(String(e.value))) {
      rejected.push({ effect: e, reason: `"${e.value}" is not a posture` });
      continue;
    }
    if (pc.rule.values && !pc.rule.values.includes(String(e.value))) {
      rejected.push({ effect: e, reason: `"${e.value}" is not allowed on ${path}` });
      continue;
    }
    kept.push({ ...e, path, reason: e.reason || "agent proposal", source: opts.agentId });
  }
  return { kept, rejected };
}

export function rejectionWarnings(agentId: string, rejected: SanitizeResult["rejected"], who?: string): string[] {
  return rejected.map((r) => `${agentId}${who ? `/${who}` : ""}: effect ${r.effect.path} ${r.effect.op} ${r.effect.value} rejected (${r.reason})`);
}
