// Agent registry: competitor agents are created per pack competitor; stakeholder agents play
// the pack actors assigned to them (adding an actor = adding data). (PROMPT §6; U3)
import type { ActorDef, ActorType, GameContext, WorldState } from "../types";
import { createActorAgent, competitorAgentId, GROUP_AGENT_IDS, type ActorAgentDef, type GroupAgentId } from "./defs/actors";
import { createAnalystParseAgent, createAnalystSuggestAgent } from "./defs/analyst";
import { createBriefingAgent, createResearchAgent } from "./defs/briefing";
import { createDirectorActivationAgent, createNarrativeAgent, createPatternAgent } from "./defs/director";
import { createEnvironmentAgent } from "./defs/environment";
import { createRedTeamAgent } from "./defs/redTeam";
import { createScribeAgent } from "./defs/scribe";
import { allActorDefs } from "./promptBuilder";
import { ROLE_CARDS } from "./roles";
import type { AgentRole, AnyAgentDef } from "./types";

const GROUP_ROLE: Record<GroupAgentId, AgentRole> = {
  customer_demand: "customer_demand",
  channel_partners: "channel_partners",
  regulator_public: "regulator_public",
  cfo: "cfo",
  operations: "operations",
  people: "people",
};

/** Default group agent by actor type (PROMPT §6 defaults; `ActorDef.agentId` overrides). */
function defaultGroup(type: ActorType, kind?: string): GroupAgentId | undefined {
  switch (type) {
    case "customer":
      return "customer_demand";
    case "partner":
      return "channel_partners";
    case "regulator":
    case "public":
      return "regulator_public";
    case "internal":
      return kind === "finance" ? "cfo" : kind === "operations" ? "operations" : "people";
    default:
      return undefined;
  }
}

export interface AgentRegistry {
  director: {
    activation: ReturnType<typeof createDirectorActivationAgent>;
    patterns: ReturnType<typeof createPatternAgent>;
    narratives: ReturnType<typeof createNarrativeAgent>;
  };
  briefing: ReturnType<typeof createBriefingAgent>;
  research: ReturnType<typeof createResearchAgent>;
  analyst: { suggest: ReturnType<typeof createAnalystSuggestAgent>; parse: ReturnType<typeof createAnalystParseAgent> };
  environment: ReturnType<typeof createEnvironmentAgent>;
  redTeam: ReturnType<typeof createRedTeamAgent>;
  scribe: ReturnType<typeof createScribeAgent>;
  /** Competitor agents (one per competitor) + stakeholder group agents that play ≥ 1 actor. */
  actorAgents: ActorAgentDef[];
  competitorAgents: ActorAgentDef[];
  /** actorId → agent id that plays it. */
  assignments: Record<string, string>;
  agentForActor(actorId: string): ActorAgentDef | undefined;
  /** Groups activated actors by agent (one call per agent per wave). */
  groupByAgent(actorIds: readonly string[]): { agent: ActorAgentDef; actorIds: string[] }[];
  /** Every agent def (for listing / tests). */
  all(): AnyAgentDef[];
  warnings: string[];
}

/**
 * Builds the agent team for a game. `state` (optional) adds actors that exist only in the world
 * state (e.g. added during play) using their type's default agent.
 */
export function createAgentRegistry(game: GameContext, state?: WorldState): AgentRegistry {
  const warnings: string[] = [];
  const defs: (ActorDef | { id: string; name: string; type: ActorType; kind?: string; agentId?: string })[] = [...allActorDefs(game)];
  if (state) {
    for (const a of Object.values(state.actors)) if (!defs.some((d) => d.id === a.id)) defs.push({ id: a.id, name: a.name, type: a.type, kind: a.kind });
  }
  const competitorAgents: ActorAgentDef[] = [];
  const groups = new Map<GroupAgentId, string[]>();
  const assignments: Record<string, string> = {};
  const seen = new Set<string>();
  for (const d of defs) {
    if (seen.has(d.id) || d.id === game.company.meta.id) continue;
    seen.add(d.id);
    if (d.type === "competitor") {
      const id = competitorAgentId(d.id);
      competitorAgents.push(createActorAgent({ id, role: "competitor", title: `Competitor: ${d.name}`, actorIds: [d.id] }));
      assignments[d.id] = id;
      continue;
    }
    if (d.type === "environment") continue; // played by the Environment agent
    let g: GroupAgentId | undefined;
    if (d.agentId) {
      if ((GROUP_AGENT_IDS as readonly string[]).includes(d.agentId)) g = d.agentId as GroupAgentId;
      else warnings.push(`actor ${d.id}: unknown agentId "${d.agentId}"; using the default for type ${d.type}`);
    }
    g ??= defaultGroup(d.type, d.kind);
    if (!g) continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(d.id);
    assignments[d.id] = g;
  }
  const groupAgents: ActorAgentDef[] = GROUP_AGENT_IDS.filter((g) => groups.has(g)).map((g) =>
    createActorAgent({ id: g, role: GROUP_ROLE[g], title: ROLE_CARDS[GROUP_ROLE[g]].title, actorIds: groups.get(g)! }),
  );
  const actorAgents = [...competitorAgents, ...groupAgents];
  const byId = new Map(actorAgents.map((a) => [a.id, a]));

  const registry: AgentRegistry = {
    director: { activation: createDirectorActivationAgent(), patterns: createPatternAgent(), narratives: createNarrativeAgent() },
    briefing: createBriefingAgent(),
    research: createResearchAgent(),
    analyst: { suggest: createAnalystSuggestAgent(), parse: createAnalystParseAgent() },
    environment: createEnvironmentAgent(),
    redTeam: createRedTeamAgent(),
    scribe: createScribeAgent(),
    actorAgents,
    competitorAgents,
    assignments,
    agentForActor(actorId) {
      const id = Object.hasOwn(assignments, actorId) ? assignments[actorId] : undefined;
      return id ? byId.get(id) : undefined;
    },
    groupByAgent(actorIds) {
      const out = new Map<string, { agent: ActorAgentDef; actorIds: string[] }>();
      for (const id of actorIds) {
        const agent = registry.agentForActor(id);
        if (!agent) continue;
        if (!out.has(agent.id)) out.set(agent.id, { agent, actorIds: [] });
        const g = out.get(agent.id)!;
        if (!g.actorIds.includes(id)) g.actorIds.push(id);
      }
      return [...out.values()];
    },
    all() {
      return [
        registry.director.activation,
        registry.director.patterns,
        registry.director.narratives,
        registry.briefing,
        registry.research,
        registry.analyst.suggest,
        registry.analyst.parse,
        ...actorAgents,
        registry.environment,
        registry.redTeam,
        registry.scribe,
      ];
    },
    warnings,
  };
  return registry;
}
