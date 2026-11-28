import { describe, expect, it } from "vitest";
import { handleApi } from "../src/api/router";

describe("api smoke", () => {
  it("GET /api/health returns 200", async () => {
    const res = await handleApi(new Request("http://localhost/api/health"), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("unknown route returns 404 JSON", async () => {
    const res = await handleApi(new Request("http://localhost/api/nope"), {});
    expect(res.status).toBe(404);
  });
});
