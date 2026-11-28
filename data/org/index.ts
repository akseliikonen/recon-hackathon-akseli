// Organisational knowledge fixtures (PROMPT_UPDATE_2 §7), keyed by company id.
// Synthetic demonstration data where labelled. Add a company: one JSON + one entry below.
import { OrgKnowledgeSchema, type OrgKnowledge } from "../../src/engine/learning/schemas";
import thansen from "./thansen.json";

const RAW: Record<string, unknown> = { thansen };

const cache = new Map<string, OrgKnowledge>();
export function orgKnowledgeFor(companyId: string | undefined): OrgKnowledge | undefined {
  if (!companyId || !Object.hasOwn(RAW, companyId)) return undefined;
  if (!cache.has(companyId)) cache.set(companyId, OrgKnowledgeSchema.parse(RAW[companyId]));
  return cache.get(companyId);
}
