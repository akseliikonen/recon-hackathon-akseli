import { handleApi } from "../../src/api/router";
import type { EngineFacade } from "../../src/api/engine";
import {
  testFutureWorld,
  testGameTree,
  testMove,
  testReactionTree,
  testRootNode,
  testWorldState,
} from "../fixtures";

export const THANSEN_REF = { companyId: "thansen", countryCode: "FI", industryId: "auto-retail" };

export async function call(method: string, path: string, body?: unknown, engine?: EngineFacade, env: Record<string, unknown> = {}, contentType: string | null = "application/json") {
  const init: RequestInit = { method, headers: contentType === null ? {} : { "content-type": contentType } };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const res = await handleApi(new Request(`http://localhost${path}`, init), env, engine);
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { res, status: res.status, json, text };
}

/** A valid body for every POST endpoint (schema-valid, engine-independent). */
export function validBodies(): Record<string, unknown> {
  const state = testWorldState();
  const move = testMove();
  const node = testRootNode();
  const world = testFutureWorld();
  const tree = testGameTree();
  const context = THANSEN_REF;
  return {
    "/api/game/new": { context, seed: 7, strategicQuestion: "Should we enter?" },
    "/api/game/entry-options": { state, context },
    "/api/game/preview": { state, move, context },
    "/api/move/parse": { state, text: "open two stores in the capital", context },
    "/api/move/suggest": { state, context },
    "/api/round/run": { node, move, context },
    "/api/round/more": { node, move, context, reactionTree: testReactionTree(), resampleSeed: 3 },
    "/api/round/choose": { tree, nodeId: tree.rootId, move, worlds: [world], worldId: world.id, context },
    "/api/report": { tree, pathLeafIds: [tree.rootId], context },
    "/api/learning/profiles": { context },
    "/api/learning/analyze": { node, move, candidates: [world], reactionTree: testReactionTree(), context, profileId: "profile-a" },
    "/api/learning/feedback": {
      belief: { profileId: "p", strategicObjectives: [], assumptions: [], expectedReactions: [], knownRisks: [], knownOpportunities: [], openQuestions: [], priorDecisions: [], disagreements: [], exploredInsights: [] },
      insight: { id: "ins-1", title: "t", themes: ["capital"], suggestedResearchQuestion: "q?" },
      kind: "needs_investigation",
      context,
    },
  };
}
