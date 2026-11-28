// Information asymmetry: what each stakeholder can observe. (U3; U7 rule 4)
//
// Visibility classes (schemas/common.ts VisibilityClassSchema):
//   public       market + environment, the company's public face (stores, prices, footprint,
//                channels, positioning), other actors' public face, public events
//   counterparty public + its own terms/commitments with the company + its own private events
//   regulator    public + filings (staff, store pipeline / permit applications)
//   internal     the company's internals (cash, plans, commitments, opportunities) — own departments
//   full         everything (white cell: Director, Environment, state model)
// Every viewer sees its own actor state in full. Nobody but "full" sees other actors'
// resources, memos, incentives or relationships, nor the simulation bookkeeping.
import type {
  ActorAction,
  ActorState,
  ActorType,
  CompanyOperating,
  CompanyState,
  Commitment,
  EnvironmentState,
  FootprintEntry,
  HomeKpis,
  Kpis,
  MarketState,
  Move,
  Opportunity,
  PipelineEntry,
  Tripwire,
  VisibilityClass,
  WorldEvent,
  WorldMeta,
  WorldState,
  Assumption,
  ChannelId,
} from "../types";
import { describeEffects } from "./describe";
import { hasOwnKey, splitPath } from "./paths";

/** Viewer kinds: any actor type, or "white" for the impartial white cell. */
export type ViewerType = ActorType | "white";

/** Default class when the actor is not in the state (data-defined `visibility` wins otherwise). */
export const DEFAULT_VISIBILITY: Record<ViewerType, VisibilityClass> = {
  competitor: "public",
  customer: "public",
  partner: "counterparty",
  regulator: "regulator",
  public: "public",
  internal: "internal",
  environment: "full",
  white: "full",
};

/** Company KPIs observable from outside (store counts, shelf prices, estimated share). */
export const PUBLIC_COMPANY_KPIS: readonly (keyof Kpis)[] = ["storesOpen", "priceIndex", "marketSharePct"];
/** Extra company KPIs a regulator sees through filings. */
export const REGULATOR_COMPANY_KPIS: readonly (keyof Kpis)[] = ["staff", "storesPipeline"];
/** Fields of OTHER actors that are observable. */
const PUBLIC_ACTOR_FIELDS = new Set(["id", "name", "type", "kind", "group", "visibility", "posture", "kpis", "lastActions"]);

export interface VisibleActor {
  id: string;
  name: string;
  type: ActorType;
  kind?: string;
  group: ActorState["group"];
  posture: ActorState["posture"];
  kpis: Record<string, number>;
  /** Public actions only. */
  lastActions: ActorAction[];
  /** Present only for the white cell. */
  resources?: Record<string, number>;
  memo?: string;
  relationship?: number;
  incentives?: ActorState["incentives"];
}

export interface VisibleCompany {
  id: string;
  kpis: Partial<Kpis>;
  footprint: FootprintEntry[];
  strategy: { entryMode: string; positioning: string; channels: ChannelId[]; activeMoves?: Move[] };
  /** Commitments the viewer may see (all for internal/full, own terms for counterparties). */
  commitments: Commitment[];
  pipeline?: PipelineEntry[];
  homeKpis?: HomeKpis;
  operating?: CompanyOperating;
  assumptions?: Assumption[];
  flags?: string[];
}

export interface VisibleState {
  viewer: { actorId: string; actorType: ViewerType; visibility: VisibilityClass };
  meta: Pick<WorldMeta, "round" | "quarterLabel" | "phase" | "companyId" | "countryCode" | "industryId"> & {
    /** The company's strategic question: internal departments and the white cell only (U3 beats U1). */
    strategicQuestion?: WorldMeta["strategicQuestion"];
    seed?: WorldMeta["seed"];
  };
  company: VisibleCompany;
  market: MarketState;
  environment: EnvironmentState;
  /** The viewer's own actor state, in full (undefined if the viewer is not an actor in the state). */
  self?: ActorState;
  /** Every other actor, as observable by the viewer. */
  actors: Record<string, VisibleActor>;
  /** Visible events, with effect details the viewer may not see removed. */
  events: WorldEvent[];
  opportunities?: Opportunity[];
  tripwires?: Tripwire[];
  memorySummary?: string;
  /** Human-readable list of what is hidden (for prompts: "you cannot see …"). */
  hidden: string[];
}

export function visibilityClassFor(actorType: ViewerType, actorId: string, state: WorldState): VisibilityClass {
  if (actorType === "white") return "full";
  return (hasOwnKey(state.actors, actorId) ? state.actors[actorId].visibility : undefined) ?? DEFAULT_VISIBILITY[actorType];
}

const isInternalish = (cls: VisibilityClass) => cls === "internal" || cls === "full";

/** May a viewer of class `cls` (actor `selfId`) observe the value at `path`? */
export function isPathVisible(cls: VisibilityClass, selfId: string, path: string, state: WorldState): boolean {
  if (cls === "full") return true;
  const [root, a, b] = splitPath(path);
  switch (root) {
    case "market":
    case "environment":
      return true;
    case "meta":
      // The strategic question is company-internal (U3 beats U1's "every prompt").
      return a !== "seed" && (a !== "strategicQuestion" || cls === "internal");
    case "actors":
      if (a === selfId) return true;
      return b === undefined || PUBLIC_ACTOR_FIELDS.has(b);
    case "company": {
      if (cls === "internal") return true;
      if (a === "kpis") {
        if (b === undefined) return false;
        if ((PUBLIC_COMPANY_KPIS as readonly string[]).includes(b)) return true;
        return cls === "regulator" && (REGULATOR_COMPANY_KPIS as readonly string[]).includes(b);
      }
      if (a === "footprint") return true;
      if (a === "strategy") return b === "entryMode" || b === "positioning" || b === "channels";
      if (a === "pipeline") return cls === "regulator";
      // commitments: per-entry filtering (counterparties see their own) — not path-visible.
      return false;
    }
    case "opportunities":
    case "tripwires":
    case "memory":
    case "nextActions":
      return cls === "internal";
    default:
      // eventLog (filtered per event), causalTimeline, mechanisms, temporaryEffects: white cell only
      return false;
  }
}

/** Is the event (as a whole) observable by the viewer? */
export function isEventVisible(cls: VisibilityClass, selfId: string, event: WorldEvent, state: WorldState): boolean {
  if (cls === "full") return true;
  if (event.type === "consistency") return false;
  if (event.actorId === selfId) return true;
  if (event.visibility !== "private") return true;
  if (cls === "internal") {
    // The company knows its own private events and private deals made with it.
    if (!event.actorId || event.source === "player") return true;
    if (hasOwnKey(state.actors, event.actorId) && state.actors[event.actorId].type === "internal") return true;
    return event.effects.some((e) => e.path.startsWith("company."));
  }
  return false;
}

function visibleEvent(cls: VisibilityClass, selfId: string, event: WorldEvent, state: WorldState): WorldEvent {
  const copy = structuredClone(event);
  if (cls === "full" || event.actorId === selfId) return copy;
  copy.effects = copy.effects.filter((e) => isPathVisible(cls, selfId, e.path, state));
  if (copy.effects.length < event.effects.length) {
    // Free text (title, description, evidence notes) may quote the hidden values: rebuild it
    // from what the viewer can see.
    const hidden = event.effects.length - copy.effects.length;
    const who =
      event.actorId && hasOwnKey(state.actors, event.actorId)
        ? state.actors[event.actorId].name
        : event.source === "player" || event.source === "model"
          ? "The company"
          : event.actorId ?? event.source;
    copy.title = copy.effects.length ? `${who} took an action (partly non-public)` : `${who} took a non-public action`;
    copy.description = [copy.effects.length ? describeEffects(copy.effects) : "", `${hidden} detail(s) not observable`].filter(Boolean).join("; ");
    copy.evidence = copy.evidence.map(({ note: _note, ...rest }) => rest);
  }
  return copy;
}

function visibleActor(actor: ActorState, cls: VisibilityClass, selfId: string): VisibleActor {
  const base: VisibleActor = {
    id: actor.id,
    name: actor.name,
    type: actor.type,
    ...(actor.kind !== undefined ? { kind: actor.kind } : {}),
    group: actor.group,
    posture: actor.posture,
    kpis: { ...actor.kpis },
    lastActions: structuredClone(cls === "full" ? actor.lastActions : actor.lastActions.filter((x) => x.visibility === "public" || x.actorId === selfId)),
  };
  if (cls === "full") {
    base.resources = { ...actor.resources };
    base.memo = actor.memo;
    if (actor.relationship !== undefined) base.relationship = actor.relationship;
    if (actor.incentives) base.incentives = structuredClone(actor.incentives);
  }
  return base;
}

function visibleCompany(company: CompanyState, cls: VisibilityClass, selfId: string, state: WorldState): VisibleCompany {
  const c = structuredClone(company);
  const flags = (company as CompanyState & { flags?: string[] }).flags;
  if (isInternalish(cls)) {
    return {
      id: state.meta.companyId,
      kpis: c.kpis,
      footprint: c.footprint,
      strategy: c.strategy,
      commitments: c.commitments,
      pipeline: c.pipeline,
      homeKpis: c.homeKpis,
      operating: c.operating,
      assumptions: c.assumptions,
      ...(flags ? { flags: [...flags] } : {}),
    };
  }
  const kpis: Partial<Kpis> = {};
  for (const k of Object.keys(c.kpis) as (keyof Kpis)[]) {
    if (isPathVisible(cls, selfId, `company.kpis.${k}`, state)) kpis[k] = c.kpis[k];
  }
  return {
    id: state.meta.companyId,
    kpis,
    footprint: c.footprint,
    strategy: { entryMode: c.strategy.entryMode, positioning: c.strategy.positioning, channels: c.strategy.channels },
    commitments: cls === "counterparty" ? c.commitments.filter((x) => x.counterpartyId === selfId) : [],
    ...(cls === "regulator" ? { pipeline: c.pipeline } : {}),
  };
}

function hiddenList(cls: VisibilityClass): string[] {
  if (cls === "full") return [];
  const others = "other actors' resources, budgets, memos, incentives and private terms";
  if (cls === "internal") return [others, "other actors' private actions and events"];
  const base = [
    "the company's cash, revenue, margins, costs and other financials",
    "the company's plans (active moves, store pipeline, capex commitments, assumptions)",
    "the company's contracts with other parties",
    others,
    "private events between other parties",
  ];
  if (cls === "regulator") base[1] = "the company's plans (active moves, capex commitments, assumptions); filed store openings are visible";
  if (cls === "counterparty") base[2] = "the company's contracts with other parties (your own terms are visible)";
  return base;
}

/**
 * Interface contract: the slice of the world state an actor can observe (U3).
 * Returns deep copies; never mutates `state`.
 */
export function visibleStateFor(actorType: ViewerType, actorId: string, state: WorldState): VisibleState {
  const cls = visibilityClassFor(actorType, actorId, state);
  const self = hasOwnKey(state.actors, actorId) ? state.actors[actorId] : undefined;
  // Null prototype: an own "__proto__" key in the state can't re-prototype the map.
  const actors: Record<string, VisibleActor> = Object.create(null);
  for (const [id, a] of Object.entries(state.actors)) {
    if (id === actorId) continue;
    actors[id] = visibleActor(a, cls, actorId);
  }
  const m = state.meta;
  const vs: VisibleState = {
    viewer: { actorId, actorType, visibility: cls },
    meta: {
      round: m.round,
      quarterLabel: m.quarterLabel,
      phase: m.phase,
      ...(isInternalish(cls) ? { strategicQuestion: m.strategicQuestion } : {}),
      companyId: m.companyId,
      countryCode: m.countryCode,
      industryId: m.industryId,
      ...(cls === "full" ? { seed: m.seed } : {}),
    },
    company: visibleCompany(state.company, cls, actorId, state),
    market: structuredClone(state.market),
    environment: structuredClone(state.environment),
    ...(self ? { self: structuredClone(self) } : {}),
    actors,
    events: state.eventLog.filter((e) => isEventVisible(cls, actorId, e, state)).map((e) => visibleEvent(cls, actorId, e, state)),
    hidden: hiddenList(cls),
  };
  if (isInternalish(cls)) {
    vs.opportunities = structuredClone(state.opportunities);
    vs.tripwires = structuredClone(state.tripwires);
    vs.memorySummary = state.memory.summary;
  }
  return vs;
}

/** Ids of events and actor actions the viewer can observe (U7 rule 4 checks `reactsTo` against these). */
export function visibleRefIds(actorType: ViewerType, actorId: string, state: WorldState): Set<string> {
  const cls = visibilityClassFor(actorType, actorId, state);
  const ids = new Set<string>();
  for (const e of state.eventLog) if (isEventVisible(cls, actorId, e, state)) ids.add(e.id);
  for (const a of Object.values(state.actors)) {
    for (const act of a.lastActions) if (cls === "full" || act.visibility === "public" || act.actorId === actorId) ids.add(act.id);
  }
  return ids;
}

/** All ref ids known to the state (events + actor actions). */
export function allRefIds(state: WorldState): Set<string> {
  const ids = new Set<string>(state.eventLog.map((e) => e.id));
  for (const a of Object.values(state.actors)) for (const act of a.lastActions) ids.add(act.id);
  return ids;
}
