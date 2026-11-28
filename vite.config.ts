import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Dev-server plugin: serves /api/* from the same router the Cloudflare Pages Function and the
 * in-browser fallback use. Settings come from `loadEnv(mode, cwd, "")` (all keys of .env,
 * .env.local, .env.[mode]; process.env wins), so LLM_MODE / OPENROUTER_API_KEY in a local .env reach the router.
 */
function apiDevMiddleware(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const sendJson = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  };
  return {
    name: "recon-api-dev-middleware",
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = req.url ?? "";
        if (url !== "/api" && !url.startsWith("/api/") && !url.startsWith("/api?")) return next();
        try {
          const { handleApi, MAX_BODY_BYTES } = (await server.ssrLoadModule("/src/api/router.ts")) as typeof import("./src/api/router");
          // Same cap as the router, enforced while reading so an oversized body is never buffered.
          const chunks: Buffer[] = [];
          let total = 0;
          for await (const chunk of req) {
            total += (chunk as Buffer).length;
            if (total > MAX_BODY_BYTES) {
              sendJson(res, 413, { error: "payload_too_large", details: `The request body exceeds the ${MAX_BODY_BYTES} byte limit.` });
              req.destroy();
              return;
            }
            chunks.push(chunk as Buffer);
          }
          const method = req.method ?? "GET";
          const hasBody = method !== "GET" && method !== "HEAD";
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
            else if (v !== undefined) headers.set(k, v);
          }
          const request = new Request(`http://${req.headers.host ?? "localhost"}${url}`, {
            method,
            headers,
            body: hasBody && chunks.length > 0 ? Buffer.concat(chunks) : undefined,
          });
          const response = await handleApi(request, env);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          server.config.logger.error(`[api] ${String(err)}`);
          sendJson(res, 500, { error: "internal_error", details: "Unexpected server error in the dev middleware; see the Vite console." });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), apiDevMiddleware(mode)],
}));
