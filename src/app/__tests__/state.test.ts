// App state, entry move building, persistence and the fake API contract.
// NOTE: vitest.config.ts currently includes only tests/**; see the Task 11 report
// ("Controller actions needed") for adding src/app/**/*.test.ts.
import { describe, expect, it } from "vitest";
import { EntryOptionsSchema, GameTreeSchema, MoveSchema, RoundResultSchema, BriefingSchema } from "../../engine/schemas";
import { createFakeApi } from "../api/fake";
import type { NewGameResult } from "../api/types";
import { money, plausibilityPct, quarterLabel } from "../lib/format";
import { countFacts } from "../lib/facts";
import { byShare, marketLeader, tripwireSummary } from "../lib/market";
import { buildEntryMove, entryProgress } from "../state/entryMove";
import { loadState, saveState, STORAGE_KEY } from "../state/persist";
import { initialState, reducer } from "../state/reducer";
import type { AppState } from "../state/types";

const api = createFakeApi(0);
const ref = { companyId: "kestrel-supply", countryCode: "XV", industryId: "auto-outdoor-retail" };

async function started(): Promise<{ state: AppState; result: NewGameResult }> {
  const result = await api.newGame({ context: ref, seed: 7, strategicQuestion: "Test question?" });
  return { state: reducer(initialState, { type: "game/started", contextRef: ref, result }), result };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

describe("fake ReconApi", () => {
  it("returns schema-valid shapes for the game start", async () => {
    const catalog = await api.catalog();
    expect(catalog.companies.length).toBeGreaterThan(0);
    expect(catalog.countries[0].industries.length).toBeGreaterThan(0);
    const { result } = await started();
    expect(GameTreeSchema.safeParse(result.tree).success).toBe(true);
    expect(BriefingSchema.safeParse(result.briefing).success).toBe(true);
    expect(result.tree.nodes[result.tree.rootId].state.meta.strategicQuestion).toBe("Test question?");
    const options = await api.entryOptions({ state: result.tree.nodes[result.tree.rootId].state, context: ref });
    expect(EntryOptionsSchema.safeParse(options).success).toBe(true);
    expect(options.decisions.map((d) => d.id)).toEqual(["entry_mode", "footprint", "positioning", "channels", "budget_pace"]);
  });

  it("runs a round and chooses a world without mutating the parent node", async () => {
    const { result } = await started();
    const root = result.tree.nodes[result.tree.rootId];
    const before = JSON.stringify(root);
    const { moves } = await api.suggestMoves({ state: root.state, context: ref });
    const round = await api.runRound({ node: root, move: moves[0], context: ref });
    expect(RoundResultSchema.safeParse(round).success).toBe(true);
    expect(round.worlds.map((w) => w.kind)).toEqual(["baseline", "critical_risk", "discovery"]);
    const chosen = await api.chooseWorld({ tree: result.tree, nodeId: root.id, move: moves[0], worlds: round.worlds, worldId: "worst", context: ref });
    expect(JSON.stringify(root)).toBe(before);
    expect(chosen.childNode.chosenWorldId).toBe(round.worlds.find((w) => w.isCriticalRisk)?.id);
    expect(chosen.childNode.pathPlausibility).toBeCloseTo(round.worlds[1].simShare);
    expect(GameTreeSchema.safeParse(chosen.tree).success).toBe(true);
  });

  it("never uses the word probability in API output field names (U4 honesty rule)", async () => {
    const { result } = await started();
    const root = result.tree.nodes[result.tree.rootId];
    const { moves } = await api.suggestMoves({ state: root.state, context: ref });
    const round = await api.runRound({ node: root, move: moves[0], context: ref });
    expect(JSON.stringify([result.tree, round])).not.toMatch(/"[A-Za-z]*[Pp]robability[A-Za-z]*":/);
  });

  it("previews year 1 and warns instead of blocking", async () => {
    const { state, result } = await started();
    const root = result.tree.nodes[result.tree.rootId];
    const options = await api.entryOptions({ state: root.state, context: ref });
    let s = reducer(state, { type: "entry/options-loaded", options });
    for (const [decisionId, optionId] of [["entry_mode", "acquire"], ["footprint", "national"], ["positioning", "price_fighter"], ["budget_pace", "accelerated"]] as const) {
      s = reducer(s, { type: "entry/select", decisionId, optionId, multi: false });
    }
    s = reducer(s, { type: "entry/select", decisionId: "channels", optionId: "stores", multi: true });
    const move = buildEntryMove(options, s.game!.entryDraft);
    const preview = await api.entryPreview({ state: root.state, move, context: ref });
    expect(preview.quarters).toHaveLength(4);
    expect(preview.totals.capexEnvelope).toBeGreaterThan(0);
    expect(preview.warnings.length).toBeGreaterThan(0);
    // Ruling: cash starts from the company's cash stock; the envelope is only a budget line.
    expect(preview.totals.cashStart).toBe(root.state.company.kpis.cash);
    expect(preview.totals.capexEnvelope).not.toBe(preview.totals.cashStart);
    expect(preview.warnings.some((w) => w.includes("exceeds") && w.includes("envelope"))).toBe(true);
  });

  it("starts the preview cash from the cash stock whichever envelope is chosen", async () => {
    const { state, result } = await started();
    const root = result.tree.nodes[result.tree.rootId];
    const options = await api.entryOptions({ state: root.state, context: ref });
    const starts: number[] = [];
    for (const optionId of ["cautious", "accelerated"]) {
      let s = reducer(state, { type: "entry/options-loaded", options });
      s = reducer(s, { type: "entry/select", decisionId: "budget_pace", optionId, multi: false });
      const preview = await api.entryPreview({ state: root.state, move: buildEntryMove(options, s.game!.entryDraft), context: ref });
      starts.push(preview.totals.cashStart);
    }
    expect(starts).toEqual([root.state.company.kpis.cash, root.state.company.kpis.cash]);
  });
});

describe("market helpers", () => {
  it("picks the leader by market share, not by list order", async () => {
    const { result } = await started();
    const competitors = [...result.context.industry.competitors].reverse();
    expect(marketLeader(competitors)?.id).toBe("ridgeline");
    expect(byShare(competitors).map((c) => c.id).slice(0, 2)).toEqual(["ridgeline", "bolt"]);
    expect(marketLeader([])).toBeUndefined();
  });

  it("derives the tripwire summary from the statuses", () => {
    expect(tripwireSummary([])).toEqual({ label: "NONE SET", worst: "ok" });
    expect(tripwireSummary([{ status: "ok" }, { status: "ok" }])).toEqual({ label: "ALL OK", worst: "ok" });
    expect(tripwireSummary([{ status: "ok" }, { status: "warning" }])).toEqual({ label: "1 WARNING", worst: "warning" });
    expect(tripwireSummary([{ status: "tripped" }, { status: "warning" }, { status: "warning" }])).toEqual({ label: "1 TRIPPED · 2 WARNING", worst: "tripped" });
  });
});

describe("reducer", () => {
  it("guards screens that need a game", () => {
    expect(reducer(initialState, { type: "screen/set", screen: "entry" }).screen).toBe("start");
  });

  it("starts a game on the briefing and resets cleanly", async () => {
    const { state } = await started();
    expect(state.screen).toBe("briefing");
    expect(state.game?.pendingMove).toBeNull();
    expect(reducer(state, { type: "game/reset" })).toEqual(initialState);
  });

  it("selects single and multi options, and clears a stale interpretation when the text changes", async () => {
    const { state } = await started();
    let s = reducer(state, { type: "entry/select", decisionId: "entry_mode", optionId: "greenfield", multi: false });
    s = reducer(s, { type: "entry/select", decisionId: "entry_mode", optionId: "acquire", multi: false });
    expect(s.game?.entryDraft.selections.entry_mode).toEqual(["acquire"]);
    s = reducer(s, { type: "entry/select", decisionId: "channels", optionId: "stores", multi: true });
    s = reducer(s, { type: "entry/select", decisionId: "channels", optionId: "ecommerce", multi: true });
    s = reducer(s, { type: "entry/select", decisionId: "channels", optionId: "stores", multi: true });
    expect(s.game?.entryDraft.selections.channels).toEqual(["ecommerce"]);

    const parsed = { ...(await api.parseMove({ state: s.game!.tree.nodes["n-root"].state, text: "open stores", context: ref })), text: "open stores" };
    s = reducer(s, { type: "entry/custom", decisionId: "footprint", text: "open stores" });
    s = reducer(s, { type: "entry/parsed", decisionId: "footprint", parsed });
    expect(s.game?.entryDraft.parsed.footprint?.text).toBe("open stores");
    s = reducer(s, { type: "entry/custom", decisionId: "footprint", text: "open stores faster" });
    expect(s.game?.entryDraft.parsed.footprint).toBeUndefined();
  });

  it("marks an edited default as the player's input and can reset it", async () => {
    const { state, result } = await started();
    const options = await api.entryOptions({ state: result.tree.nodes[result.tree.rootId].state, context: ref });
    let s = reducer(state, { type: "entry/options-loaded", options });
    s = reducer(s, { type: "entry/default-edit", id: "as-marketing", patch: { value: 6 } });
    const edited = s.game?.entryDraft.defaults?.find((a) => a.id === "as-marketing");
    expect(edited).toMatchObject({ value: 6, provenance: "user_provided", owner: "player" });
    s = reducer(s, { type: "entry/default-reset", id: "as-marketing" });
    expect(s.game?.entryDraft.defaults?.find((a) => a.id === "as-marketing")).toEqual(options.defaults.find((a) => a.id === "as-marketing"));
  });

  it("commits the entry move as the pending move and never touches tree nodes", async () => {
    const { state, result } = await started();
    const options = await api.entryOptions({ state: result.tree.nodes[result.tree.rootId].state, context: ref });
    let s = reducer(state, { type: "entry/options-loaded", options });
    expect(entryProgress(options, s.game!.entryDraft)).toMatchObject({ decided: 0, total: 5 });
    for (const d of options.decisions) s = reducer(s, { type: "entry/select", decisionId: d.id, optionId: d.options[0].id, multi: d.multi });
    s = reducer(s, { type: "entry/cities", cities: ["aldermere"] });
    expect(entryProgress(options, s.game!.entryDraft).missing).toEqual([]);
    const move = buildEntryMove(options, s.game!.entryDraft);
    expect(MoveSchema.safeParse(move).success).toBe(true);
    expect(move.actions.some((a) => a.lever === "location" && a.action === "select_cities")).toBe(true);
    const treeBefore = s.game!.tree;
    s = reducer(s, { type: "entry/committed", move });
    expect(s.screen).toBe("war-room");
    expect(s.game?.pendingMove?.id).toBe("move-entry");
    expect(s.game?.tree).toBe(treeBefore);
  });

  it("jumps only to nodes that exist", async () => {
    const { state } = await started();
    expect(reducer(state, { type: "tree/goto", nodeId: "nope" })).toBe(state);
  });
});

describe("persistence (recon.game.v1)", () => {
  it("round-trips the game and drops a corrupt save", async () => {
    const { state } = await started();
    const storage = memoryStorage();
    expect(saveState(state, storage)).toBe(true);
    expect(storage.map.has(STORAGE_KEY)).toBe(true);
    const loaded = loadState(storage);
    expect(loaded.screen).toBe("briefing");
    expect(loaded.game?.tree.rootId).toBe(state.game?.tree.rootId);

    storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, screen: "entry", game: { tree: { nodes: {} } } }));
    expect(loadState(storage)).toEqual(initialState);
    storage.setItem(STORAGE_KEY, "{not json");
    expect(loadState(storage)).toEqual(initialState);

    saveState(initialState, storage);
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
  });

  it("defaults a missing or malformed entry draft and keeps unknown session fields", async () => {
    const { state } = await started();
    const storage = memoryStorage();
    const game = { ...state.game!, extraFromALaterTask: { kept: true } } as Record<string, unknown>;
    delete game.entryDraft;
    storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, screen: "entry", game }));
    let loaded = loadState(storage);
    expect(loaded.screen).toBe("entry");
    expect(loaded.game?.entryDraft).toEqual({ selections: {}, custom: {}, parsed: {}, cities: [], defaults: null });
    expect((loaded.game as unknown as { extraFromALaterTask: unknown }).extraFromALaterTask).toEqual({ kept: true });

    game.entryDraft = { selections: { entry_mode: ["greenfield"], footprint: "pilot" }, custom: { channels: 3, positioning: "cheap" }, parsed: { positioning: { text: "cheap" } }, cities: ["aldermere", 7], defaults: "nope" };
    game.pendingMove = { id: "broken" };
    game.entryOptions = { decisions: "nope" };
    storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, screen: "entry", game }));
    loaded = loadState(storage);
    expect(loaded.game?.entryDraft).toEqual({ selections: { entry_mode: ["greenfield"] }, custom: { positioning: "cheap" }, parsed: {}, cities: ["aldermere"], defaults: null });
    expect(loaded.game?.pendingMove).toBeNull();
    expect(loaded.game?.entryOptions).toBeNull();
  });

  it("drops a save whose context ref is missing or invalid", async () => {
    const { state } = await started();
    const storage = memoryStorage();
    for (const contextRef of [undefined, { countryCode: "XV", industryId: "auto-outdoor-retail" }, "kestrel"]) {
      storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, screen: "briefing", game: { ...state.game!, contextRef } }));
      expect(loadState(storage)).toEqual(initialState);
    }
  });

  it("reports a failed write instead of throwing", async () => {
    const { state } = await started();
    const full = { setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => undefined };
    expect(saveState(state, full)).toBe(false);
  });
});

describe("formatting", () => {
  it("rounds money without inventing precision", () => {
    expect(money(382_000_000)).toBe("€382M");
    expect(money(1_450_000)).toBe("€1.45M");
    expect(money(2_400_000_000)).toBe("€2.4bn");
    expect(money(-603_000)).toBe("−€603k");
    expect(money(0)).toBe("€0");
  });

  it("formats path plausibility and quarter labels", () => {
    expect(plausibilityPct(1)).toBe("100%");
    expect(plausibilityPct(0.074)).toBe("7.4%");
    expect(plausibilityPct(0.0004)).toBe("<0.1%");
    expect(quarterLabel(2027, 1, 0)).toBe("Q1 2027");
    expect(quarterLabel(2027, 1, 5)).toBe("Q2 2028");
  });

  it("counts facts by confidence and provenance", () => {
    const counts = countFacts({ a: { value: 1, confidence: "verified", provenance: "fact" }, b: [{ value: "x", confidence: "placeholder", provenance: "assumption" }] });
    expect(counts.total).toBe(2);
    expect(counts.confidence.verified).toBe(1);
    expect(counts.provenance.assumption).toBe(1);
  });
});
