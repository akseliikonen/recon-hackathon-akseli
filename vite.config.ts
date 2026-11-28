import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";

// Dev-server plugin: serves /api/* from the same router the Cloudflare
// Pages Function and the in-browser fallback use.
function apiDevMiddleware(): Plugin {
  return {
    name: "recon-api-dev-middleware",
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/api/")) return next();
        try {
          const { handleApi } = await server.ssrLoadModule("/src/api/router.ts");
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const method = req.method ?? "GET";
          const hasBody = method !== "GET" && method !== "HEAD";
          const request = new Request(`http://${req.headers.host ?? "localhost"}${url}`, {
            method,
            headers: req.headers as Record<string, string>,
            body: hasBody ? Buffer.concat(chunks) : undefined,
          });
          const response: Response = await handleApi(request, process.env);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ ok: false, error: String(err) }));
        }
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), apiDevMiddleware()],
});
