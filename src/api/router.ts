// API router shared by the Cloudflare Pages Function, the Vite dev middleware
// and the in-browser fallback. Stub: Task 10 implements the real endpoints.

/** Environment bindings / variables (see .env.example). */
export interface Env {
  LLM_MODE?: string;
  MODEL_FAST?: string;
  MODEL_SMART?: string;
  OPENROUTER_API_KEY?: string;
  FIRECRAWL_API_KEY?: string;
  [key: string]: unknown;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function handleApi(request: Request, _env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname.endsWith("/api/health")) {
    return json({ ok: true });
  }
  return json({ ok: false, error: "not_found" }, 404);
}
