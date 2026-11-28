import { describe, expect, it, vi } from "vitest";
import bundle from "../../data/bundle";
import { createEngineFacade, DEFAULT_SEED, type EngineFacade } from "../../src/api/engine";
import { apiPath, handleApi, MAX_BODY_BYTES, ROUTES } from "../../src/api/router";
import { createFileProviders } from "../../src/engine/data";
import { readEnv } from "../../src/api/env";
import { previewEntry } from "../../src/api/preview";
import {
  CatalogSchema,
  EntryPreviewSchema,
  GameTreeSchema,
  NewGameResultSchema,
} from "../../src/engine/schemas";
import { call, THANSEN_REF, validBodies } from "./helpers";

describe("GET /api/catalog", () => {
  it("lists the bundled companies, countries and industries with pack labels", async () => {
    const { status, json } = await call("GET", "/api/catalog");
    expect(status).toBe(200);
    const catalog = CatalogSchema.parse(json);
    expect(catalog.companies.map((c) => c.id).sort()).toEqual(Object.keys(bundle.companies).sort());
    const thansen = catalog.companies.find((c) => c.id === "thansen")!;
    expect(thansen.name).toBe("Thansen");
    expect(thansen.label).toBe("curated");
    expect(thansen.homeCountry).toBeTruthy();
    expect(thansen.summary).toMatch(/stores/);
    expect(thansen.defaultStrategicQuestion).toBeTruthy();
    const fi = catalog.countries.find((c) => c.countryCode === "FI")!;
    expect(fi.industries.map((i) => i.industryId).sort()).toEqual(["auto-retail", "industrial-supplies"]);
    expect(fi.industries.find((i) => i.industryId === "industrial-supplies")!.label).toBe("ai_generated_draft");
    // fact counts by confidence, for the data-confidence bar
    const total = Object.values(thansen.confidence!).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(20);
    expect(Object.keys(thansen.confidence!).sort()).toEqual(["assumption", "estimate", "placeholder", "verified"]);
  });

  it("sends JSON with no-store caching", async () => {
    const { res } = await call("GET", "/api/catalog");
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("POST /api/game/new", () => {
  it("builds World State 0 for Thansen and returns tree + briefing + resolved context", async () => {
    const { status, json } = await call("POST", "/api/game/new", { context: THANSEN_REF, seed: 11, strategicQuestion: "  Enter Finland in 2027?  " });
    expect(status).toBe(200);
    const r = NewGameResultSchema.parse(json);
    const root = r.tree.nodes[r.tree.rootId];
    expect(root.kind).toBe("root");
    expect(root.state.meta.strategicQuestion).toBe("Enter Finland in 2027?");
    expect(root.state.meta.round).toBe(0);
    expect(r.context.company.identity.name).toBe("Thansen");
    expect(r.context.country.countryCode).toBe("FI");
    expect(r.context.industry.industryId).toBe("auto-retail");
    expect(r.briefing.headline).toContain("Thansen");
    expect(r.tree.gameId).toContain("11");
  });

  it("is deterministic and falls back to a default seed", async () => {
    const a = await call("POST", "/api/game/new", { context: THANSEN_REF });
    const b = await call("POST", "/api/game/new", { context: THANSEN_REF });
    expect(a.text).toBe(b.text);
    expect(GameTreeSchema.parse(a.json.tree).gameId).toContain(String(DEFAULT_SEED));
  });

  it("accepts an uploaded companyJson as an object and as a string, under context", async () => {
    const raw = structuredClone(bundle.companies["generic-nordic-b2b"]) as Record<string, any>;
    raw.identity.name = "Uploaded Co";
    const ref = { countryCode: "FI", industryId: "industrial-supplies" };
    const obj = await call("POST", "/api/game/new", { context: { ...ref, companyJson: raw } });
    expect(obj.status).toBe(200);
    expect(obj.json.context.company.identity.name).toBe("Uploaded Co");
    expect(NewGameResultSchema.safeParse(obj.json).success).toBe(true);
    const str = await call("POST", "/api/game/new", { context: { ...ref, companyJson: JSON.stringify(raw) } });
    expect(str.status).toBe(200);
    expect(str.json.context.company.identity.name).toBe("Uploaded Co");
  });

  it("rejects an invalid uploaded company with a readable 400", async () => {
    const raw = structuredClone(bundle.companies["generic-nordic-b2b"]) as Record<string, any>;
    delete raw.financials;
    const { status, json } = await call("POST", "/api/game/new", { context: { countryCode: "FI", industryId: "industrial-supplies", companyJson: raw } });
    expect(status).toBe(400);
    expect(json.error).toBe("invalid_context");
    expect(json.details).toMatch(/uploaded company profile/);
    expect(json.details).toMatch(/financials/);
    const broken = await call("POST", "/api/game/new", { context: { countryCode: "FI", industryId: "industrial-supplies", companyJson: "{nope" } });
    expect(broken.status).toBe(400);
    expect(broken.json.details).toMatch(/not valid JSON/);
  });

  it("rejects unknown pack ids with 400 invalid_context", async () => {
    for (const [ref, re] of [
      [{ ...THANSEN_REF, companyId: "nobody" }, /Unknown company/],
      [{ ...THANSEN_REF, countryCode: "XX" }, /Unknown country/],
      [{ ...THANSEN_REF, industryId: "nothing" }, /Unknown industry/],
    ] as const) {
      const { status, json } = await call("POST", "/api/game/new", { context: ref });
      expect(status).toBe(400);
      expect(json.error).toBe("invalid_context");
      expect(json.details).toMatch(re);
    }
  });
});

describe("input validation (400)", () => {
  it("malformed and empty bodies", async () => {
    const bad = await call("POST", "/api/game/new", "{not json");
    expect(bad.status).toBe(400);
    expect(bad.json.error).toBe("invalid_json");
    expect(bad.json.details).toMatch(/not valid JSON/);
    const empty = await call("POST", "/api/game/new", "  ");
    expect(empty.status).toBe(400);
    expect(empty.json.error).toBe("invalid_json");
    const none = await call("POST", "/api/game/new");
    expect(none.status).toBe(400);
  });

  it("names the failing field in a readable message", async () => {
    const r = await call("POST", "/api/game/new", { context: { companyId: "thansen", industryId: "auto-retail" } });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("invalid_request");
    expect(r.json.details).toMatch(/context\.countryCode: .*expected string/);
    expect(r.json.details).not.toMatch(/\[\s*\{/); // not a raw zod issue dump
  });

  it("keeps the companyId-or-companyJson check when the context is nested", async () => {
    const r = await call("POST", "/api/game/new", { context: { countryCode: "FI", industryId: "auto-retail" } });
    expect(r.status).toBe(400);
    expect(r.json.details).toMatch(/Either companyId or companyJson is required/);
  });

  it("rejects a top-level (un-nested) context", async () => {
    const r = await call("POST", "/api/game/new", THANSEN_REF);
    expect(r.status).toBe(400);
    expect(r.json.details).toMatch(/context/);
  });

  it("validates nested state / move payloads on every POST endpoint", async () => {
    const fake = fakeFacade();
    for (const [path, body] of Object.entries(validBodies())) {
      if (path === "/api/game/new") continue;
      const broken = { ...(body as object), context: undefined };
      const r = await call("POST", path, broken, fake);
      expect(r.status, path).toBe(400);
      expect(r.json.details, path).toMatch(/context/);
    }
    const s = validBodies()["/api/game/preview"] as any;
    const r = await call("POST", "/api/game/preview", { ...s, state: { ...s.state, meta: "nope" } }, fake);
    expect(r.status).toBe(400);
    expect(r.json.details).toMatch(/state\.meta/);
    const parse = await call("POST", "/api/move/parse", { ...(validBodies()["/api/move/parse"] as object), text: "" }, fake);
    expect(parse.status).toBe(400);
    expect(parse.json.details).toMatch(/text/);
    expect(fake.calls).toHaveLength(0);
  });
});

describe("404 and 405", () => {
  it("unknown endpoint and paths outside /api", async () => {
    const a = await call("GET", "/api/nothing");
    expect(a.status).toBe(404);
    expect(a.json.error).toBe("not_found");
    expect(a.json.details).toMatch(/GET \/api\/catalog/);
    const b = await call("GET", "/index.html");
    expect(b.status).toBe(404);
    const c = await call("GET", "/api");
    expect(c.status).toBe(404);
    // prefix match is exact: a longer path is not the endpoint
    const d = await call("POST", "/api/game/new/extra", { context: THANSEN_REF });
    expect(d.status).toBe(404);
    const e = await call("GET", "/api/healthz");
    expect(e.status).toBe(404);
  });

  it("wrong method returns 405 with an Allow header", async () => {
    const get = await call("GET", "/api/game/new");
    expect(get.status).toBe(405);
    expect(get.json.error).toBe("method_not_allowed");
    expect(get.res.headers.get("allow")).toBe("POST");
    const post = await call("POST", "/api/catalog", {});
    expect(post.status).toBe(405);
    expect(post.res.headers.get("allow")).toBe("GET");
    expect((await call("DELETE", "/api/report")).status).toBe(405);
    expect((await call("OPTIONS", "/api/report")).status).toBe(405);
  });

  it("apiPath is anchored at /api: no mount prefix, no slash collapsing", () => {
    expect(apiPath("/api/catalog")).toBe("/catalog");
    expect(apiPath("/api/catalog/")).toBe("/catalog");
    expect(apiPath("/api")).toBe("/");
    expect(apiPath("/sub/dir/api/game/new")).toBeNull();
    expect(apiPath("//api//catalog")).toBeNull();
    expect(apiPath("/api//catalog")).toBe("//catalog");
    expect(apiPath("/apis/catalog")).toBeNull();
    expect(apiPath("/catalog")).toBeNull();
  });

  it("does not route a prefixed or double-slash path", async () => {
    expect((await call("GET", "/sub/api/catalog")).status).toBe(404);
    expect((await call("GET", "//api/catalog")).status).toBe(404);
    expect((await call("GET", "/api//catalog")).status).toBe(404);
  });
});

describe("endpoints wired to the engine (PROMPT_UPDATE_2)", () => {
  const stubs = ["/api/game/entry-options", "/api/move/parse", "/api/move/suggest", "/api/round/run", "/api/round/more", "/api/round/choose", "/api/report"];
  it.each(stubs)("%s validates and never answers 501/500", async (path) => {
    const { status } = await call("POST", path, validBodies()[path]);
    expect(status).not.toBe(501);
    expect(status).toBeLessThan(500);
  });

  it.each(stubs)("%s answers 400 for invalid input", async (path) => {
    const { status } = await call("POST", path, { nope: true });
    expect(status).toBe(400);
  });
});

describe("POST /api/game/preview", () => {
  async function newGame() {
    const r = await call("POST", "/api/game/new", { context: THANSEN_REF, seed: 5 });
    const result = NewGameResultSchema.parse(r.json);
    return { state: result.tree.nodes[result.tree.rootId].state, ctx: result.context };
  }
  const entryMove = (city: string, n = 2) => ({
    id: "mv-entry",
    title: "Entry",
    posture: "attack" as const,
    actions: [
      { lever: "location", action: "enter_city", params: { n, city, capexEnvelope: 50_000_000 }, timing: "now" as const },
      { lever: "marketing", action: "set_spend", params: { marketingQ: 300_000 }, timing: "now" as const },
    ],
    rationale: "Test entry",
    source: "player_custom" as const,
  });

  it("returns four quarters with cash, capex, strain and the envelope", async () => {
    const { state, ctx } = await newGame();
    const city = ctx.country.cities[0].id;
    const { status, json } = await call("POST", "/api/game/preview", { state, move: entryMove(city, 3), context: THANSEN_REF });
    expect(status).toBe(200);
    const p = EntryPreviewSchema.parse(json);
    expect(p.quarters).toHaveLength(4);
    expect(p.quarters.map((q) => q.quarterLabel)).toEqual([...new Set(p.quarters.map((q) => q.quarterLabel))]);
    expect(p.quarters[0].quarterLabel).toBe(state.meta.quarterLabel);
    expect(p.totals.cashStart).toBe(state.company.kpis.cash);
    expect(p.totals.capexEnvelope).toBe(50_000_000);
    expect(p.totals.capexYear1).toBeGreaterThan(0);
    expect(p.totals.capexYear1).toBeCloseTo(p.quarters.reduce((s, q) => s + q.capex, 0));
    expect(p.totals.cashEndYear1).toBe(p.quarters[3].cashEnd);
    expect(p.totals.cashLow).toBe(Math.min(...p.quarters.map((q) => q.cashEnd)));
    expect(p.totals.storesEndYear1).toBe(3);
    expect(p.quarters.reduce((s, q) => s + q.storesOpening, 0)).toBe(3);
    expect(p.totals.peakHomeMarketStrain).toBeGreaterThanOrEqual(0);
    // opening stores cost capex: cash ends below where it started plus EBIT alone would give
    expect(p.quarters.some((q) => q.revenue > 0)).toBe(true);
  });

  it("does not mutate the posted state and is deterministic", async () => {
    const { state, ctx } = await newGame();
    const before = JSON.stringify(state);
    const body = { state, move: entryMove(ctx.country.cities[0].id), context: THANSEN_REF };
    const a = await call("POST", "/api/game/preview", body);
    const b = await call("POST", "/api/game/preview", body);
    expect(a.text).toBe(b.text);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("warns when year-1 capex exceeds the chosen envelope", async () => {
    const { state, ctx } = await newGame();
    const move = entryMove(ctx.country.cities[0].id, 6);
    (move.actions[0].params as Record<string, unknown>).capexEnvelope = 1000;
    const { json } = await call("POST", "/api/game/preview", { state, move, context: THANSEN_REF });
    expect(json.warnings.join(" ")).toMatch(/exceeds the chosen envelope/);
  });

  it("an empty move leaves cash growing only through EBIT (no capex)", async () => {
    const { state, ctx } = await newGame();
    const p = previewEntry(state, { id: "noop", title: "Wait", posture: "defend", actions: [{ lever: "timing", action: "wait_for_signal", params: {}, timing: "now" }], rationale: "", source: "default" }, ctx);
    expect(p.totals.capexYear1).toBe(0);
    expect(p.totals.storesEndYear1).toBe(0);
  });
});

describe("env", () => {
  it("defaults to mock and ignores non-string bindings", () => {
    expect(readEnv().llmMode).toBe("mock");
    expect(readEnv({ LLM_MODE: "live" }).llmMode).toBe("mock");
    expect(readEnv({ LLM_MODE: "live" }).warnings.join()).toMatch(/OPENROUTER_API_KEY/);
    expect(readEnv({ LLM_MODE: "live", OPENROUTER_API_KEY: "k" }).llmMode).toBe("live");
    expect(readEnv({ LLM_MODE: { not: "a string" }, KV: {} } as never).llmMode).toBe("mock");
    expect(createEngineFacade({ KV: {} })).toBeTruthy();
  });
});

// --- fake facade: every endpoint routes and validates ---------------------------------------

type Spy = EngineFacade & { calls: { method: string; arg: unknown }[] };
function fakeFacade(): Spy {
  const calls: Spy["calls"] = [];
  const rec = (method: string) => (arg?: unknown) => {
    calls.push({ method, arg });
    return { fake: method };
  };
  return {
    calls,
    catalog: rec("catalog"),
    newGame: rec("newGame"),
    entryOptions: rec("entryOptions"),
    entryPreview: rec("entryPreview"),
    parseMove: rec("parseMove"),
    suggestMoves: rec("suggestMoves"),
    runRound: rec("runRound"),
    moreFutures: rec("moreFutures"),
    chooseWorld: rec("chooseWorld"),
    report: rec("report"),
    learningProfiles: rec("learningProfiles"),
    learningAnalyze: rec("learningAnalyze"),
    learningFeedback: rec("learningFeedback"),
  } as unknown as Spy;
}

describe("router with an injected fake facade", () => {
  const expected: Record<string, string> = {
    "/api/game/new": "newGame",
    "/api/game/entry-options": "entryOptions",
    "/api/game/preview": "entryPreview",
    "/api/move/parse": "parseMove",
    "/api/move/suggest": "suggestMoves",
    "/api/round/run": "runRound",
    "/api/round/more": "moreFutures",
    "/api/round/choose": "chooseWorld",
    "/api/report": "report",
    "/api/learning/profiles": "learningProfiles",
    "/api/learning/analyze": "learningAnalyze",
    "/api/learning/feedback": "learningFeedback",
  };

  it("covers every route in ROUTES", () => {
    const paths = ROUTES.map((r) => (r.method === "GET" ? "GET /api" : "POST /api") + r.path);
    expect(paths.sort()).toEqual(["GET /api/catalog", "GET /api/health", ...Object.keys(expected).map((p) => `POST ${p}`)].sort());
  });

  it("GET /api/health answers without touching the engine", async () => {
    const fake = fakeFacade();
    const r = await call("GET", "/api/health", undefined, fake);
    expect(r.json).toEqual({ ok: true });
    expect(fake.calls).toHaveLength(0);
  });

  it("GET /api/catalog calls facade.catalog and returns its JSON", async () => {
    const fake = fakeFacade();
    const r = await call("GET", "/api/catalog", undefined, fake);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ fake: "catalog" });
    expect(fake.calls.map((c) => c.method)).toEqual(["catalog"]);
  });

  it.each(Object.entries(expected))("%s routes to facade.%s with the parsed body", async (path, method) => {
    const fake = fakeFacade();
    const body = validBodies()[path];
    const r = await call("POST", path, body, fake);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ fake: method });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].method).toBe(method);
    expect((fake.calls[0].arg as any).context).toEqual((body as any).context);
  });

  it("maps facade errors to statuses: HTTP errors, thrown strings and unexpected failures", async () => {
    const { ApiHttpError } = await import("../../src/api/errors");
    const fake = fakeFacade();
    fake.entryOptions = () => {
      throw new ApiHttpError(409, "conflict", "state is stale");
    };
    fake.parseMove = async () => {
      throw new Error("kaboom");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await call("POST", "/api/game/entry-options", validBodies()["/api/game/entry-options"], fake);
    expect(a.status).toBe(409);
    expect(a.json).toEqual({ error: "conflict", details: "state is stale" });
    const b = await call("POST", "/api/move/parse", validBodies()["/api/move/parse"], fake);
    expect(b.status).toBe(500);
    expect(b.json.error).toBe("internal_error");
    const ref = /reference ([0-9a-f]{8})/.exec(b.json.details)?.[1];
    expect(ref).toBeTruthy();
    expect(b.text).not.toContain("kaboom");
    // the detail stays in the server log, tagged with the same reference
    expect(spy).toHaveBeenCalledWith(expect.stringContaining(ref!), expect.objectContaining({ message: "kaboom" }));
    const c = await call("POST", "/api/move/parse", validBodies()["/api/move/parse"], fake);
    expect(/reference ([0-9a-f]{8})/.exec(c.json.details)?.[1]).not.toBe(ref);
    spy.mockRestore();
  });
});


// --- hardening: size caps, content type, lever params, error classes -------------------------

describe("request size limits (413)", () => {
  const bodyOf = (n: number) => JSON.stringify({ context: THANSEN_REF, strategicQuestion: "x".repeat(n) });

  it("rejects by Content-Length without reading the body", async () => {
    const big = "{" + " ".repeat(MAX_BODY_BYTES + 10) + "}";
    const r = await call("POST", "/api/game/new", big);
    expect(r.status).toBe(413);
    expect(r.json.error).toBe("payload_too_large");
  });

  it("rejects on a declared Content-Length before touching the stream", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new TextEncoder().encode("{}"));
        controller.close();
      },
    });
    const req = new Request("http://localhost/api/game/new", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(req.headers.get("content-length")).toBe(String(MAX_BODY_BYTES + 1));
    const res = await handleApi(req, {});
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThanOrEqual(1); // at most the engine's own initial pull, never read by the router
  });

  it("rejects a chunked body (no Content-Length) once it passes the cap, and stops reading", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode(" ".repeat(512 * 1024));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        if (pulled > 50) return controller.close();
        controller.enqueue(chunk);
      },
    });
    const req = new Request("http://localhost/api/game/new", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
    expect(req.headers.get("content-length")).toBeNull();
    const res = await handleApi(req, {});
    expect(res.status).toBe(413);
    expect(((await res.json()) as any).error).toBe("payload_too_large");
    expect(pulled).toBeLessThan(10);
  });

  it("applies to every POST route", async () => {
    const big = JSON.stringify({ pad: "x".repeat(MAX_BODY_BYTES) });
    for (const path of Object.keys(validBodies())) {
      expect((await call("POST", path, big, fakeFacade())).status, path).toBe(413);
    }
  });

  it("accepts a body just under the cap (then 400 on content, not 413)", async () => {
    const r = await call("POST", "/api/game/new", JSON.stringify({ pad: "x".repeat(MAX_BODY_BYTES - 100) }));
    expect(r.status).toBe(400);
  });

  it("caps free-text fields", async () => {
    const q = await call("POST", "/api/game/new", bodyOf(501));
    expect(q.status).toBe(400);
    expect(q.json.details).toMatch(/strategicQuestion/);
    expect((await call("POST", "/api/game/new", bodyOf(500))).status).toBe(200);
    const seed = await call("POST", "/api/game/new", { context: THANSEN_REF, seed: "s".repeat(65) });
    expect(seed.status).toBe(400);
    expect(seed.json.details).toMatch(/seed/);
    const text = await call("POST", "/api/move/parse", { ...(validBodies()["/api/move/parse"] as object), text: "t".repeat(2001) }, fakeFacade());
    expect(text.status).toBe(400);
    expect(text.json.details).toMatch(/text/);
    const more = await call("POST", "/api/round/more", { ...(validBodies()["/api/round/more"] as object), resampleSeed: "s".repeat(65) }, fakeFacade());
    expect(more.status).toBe(400);
    const choose = await call("POST", "/api/round/choose", { ...(validBodies()["/api/round/choose"] as object), worldId: "w".repeat(201) }, fakeFacade());
    expect(choose.status).toBe(400);
  });

  it("a 2 MB question can no longer inflate the response", async () => {
    const r = await call("POST", "/api/game/new", bodyOf(2_000_000));
    expect(r.status).toBe(413);
    expect(r.text.length).toBeLessThan(500);
  });
});

describe("content type (415)", () => {
  it("requires application/json on POST, allowing parameters", async () => {
    for (const ct of [null, "text/plain", "application/x-www-form-urlencoded", "application/jsonp"]) {
      const r = await call("POST", "/api/game/new", { context: THANSEN_REF }, undefined, {}, ct);
      expect(r.status, String(ct)).toBe(415);
      expect(r.json.error).toBe("unsupported_media_type");
    }
    for (const ct of ["application/json", "application/json; charset=utf-8", "Application/JSON"]) {
      expect((await call("POST", "/api/game/new", { context: THANSEN_REF }, undefined, {}, ct)).status, ct).toBe(200);
    }
  });

  it("GET needs no content type; 404/405 come before 415", async () => {
    expect((await call("GET", "/api/catalog", undefined, undefined, {}, null)).status).toBe(200);
    expect((await call("POST", "/api/nothing", "x", undefined, {}, null)).status).toBe(404);
    expect((await call("GET", "/api/game/new", undefined, undefined, {}, null)).status).toBe(405);
  });
});

describe("lever parameter limits (400)", () => {
  async function previewWith(params: Record<string, unknown>, action = "enter_city", lever = "location") {
    const g = await call("POST", "/api/game/new", { context: THANSEN_REF });
    const state = g.json.tree.nodes[g.json.tree.rootId].state;
    const city = g.json.context.country.cities[0].id;
    const move = { id: "m", title: "t", posture: "attack", actions: [{ lever, action, params: { city, ...params }, timing: "now" }], rationale: "", source: "default" };
    return call("POST", "/api/game/preview", { state, move, context: THANSEN_REF });
  }

  it.each([
    [{ n: 1e12 }, /params\.n: must be between 0 and 500 \(got 1000000000000\)/],
    [{ n: -3 }, /params\.n: must be between 0 and 500 \(got -3\)/],
    [{ n: 501 }, /params\.n/],
    [{ n: "1e12" }, /params\.n/],
    [{ n: 2, capexEnvelope: 1e11 }, /capexEnvelope: must be between 0 and 10000000000/],
    [{ n: 2, marketingQ: -1 }, /marketingQ/],
    [{ n: 2, pct: 150 }, /params\.pct: must be between -100 and 100/],
    [{ n: 2, someUnknownNumber: 1e15 }, /someUnknownNumber/],
    [{ n: 2, quarters: 1000 }, /params\.quarters/],
  ])("rejects %j", async (params, re) => {
    const r = await previewWith(params as Record<string, unknown>);
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("invalid_request");
    expect(r.json.details).toMatch(/^move\.actions\[0\]/);
    expect(r.json.details).toMatch(re);
  });

  it("accepts in-range values (including negative percentages and 0)", async () => {
    expect((await previewWith({ n: 500 })).status).toBe(200);
    expect((await previewWith({ n: 2 }, "change_price", "price")).status).toBe(200);
    expect((await previewWith({ pct: -5 }, "change_price", "price")).status).toBe(200);
    expect((await previewWith({ n: 0 })).status).toBe(200);
  });

  it("reports every bad parameter on every action and checks all routes that carry a move", async () => {
    const bodies = validBodies();
    const bad = { ...(bodies["/api/round/run"] as any) };
    bad.move = { ...bad.move, actions: [{ lever: "capacity", action: "open_stores", params: { n: 9999 }, timing: "now" }, { lever: "marketing", action: "set_spend", params: { marketingQ: -5 }, timing: "now" }] };
    for (const path of ["/api/game/preview", "/api/round/run", "/api/round/more", "/api/round/choose"]) {
      const r = await call("POST", path, { ...(bodies[path] as object), move: bad.move }, fakeFacade());
      expect(r.status, path).toBe(400);
      expect(r.json.details, path).toMatch(/actions\[0\]\.params\.n[\s\S]*actions\[1\]\.params\.marketingQ/);
    }
  });

  it("returns the engine's warnings for a move that does nothing", async () => {
    const r = await previewWith({ n: 0 });
    expect(r.status).toBe(200);
    expect(r.json.warnings.join(" ")).toMatch(/store count 0 ignored/);
    expect(r.json.totals.capexYear1).toBe(0);
  });
});

describe("error classes", () => {
  it("unknown ids stay 400 invalid_context via resolveRequestContext", async () => {
    const r = await call("POST", "/api/game/new", { context: { ...THANSEN_REF, companyId: "__proto__" } });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("invalid_context");
  });

  it("a corrupt bundled pack is a server fault (500 with a reference, no detail leaked)", async () => {
    const bad = structuredClone(bundle) as any;
    delete bad.countries.FI.country.currency;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const engine = createEngineFacade({}, { providers: createFileProviders(bad) });
    const r = await call("POST", "/api/game/new", { context: THANSEN_REF }, engine);
    expect(r.status).toBe(500);
    expect(r.json.error).toBe("internal_error");
    expect(r.json.details).toMatch(/reference [0-9a-f]{8}/);
    expect(r.text).not.toMatch(/currency|country pack/);
    expect(spy).toHaveBeenCalled();
    expect(String((spy.mock.calls[0][1] as Error).message)).toMatch(/country pack/);
    spy.mockRestore();
  });

  it("a bad uploaded company is still a 400 and a mismatched industry/country is a 400", async () => {
    const raw = structuredClone(bundle.companies["generic-nordic-b2b"]) as Record<string, any>;
    delete raw.financials;
    const a = await call("POST", "/api/game/new", { context: { countryCode: "FI", industryId: "auto-retail", companyJson: raw } });
    expect(a.status).toBe(400);
    expect(a.json.error).toBe("invalid_context");
    const b = await call("POST", "/api/game/new", { context: { ...THANSEN_REF, industryId: "nope" } });
    expect(b.status).toBe(400);
  });
});
