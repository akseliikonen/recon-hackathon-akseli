# Decisions

- **M0 / TypeScript and dependency versions:** installed the current latest releases from npm (TypeScript 7, Vite 8, Vitest 5, React 19, zod 4). Revisit if a later task hits an incompatibility.
- **M0 / Pages Function typing:** `functions/api/[[path]].ts` types its context as `{ request, env }` locally instead of `PagesFunction` from `@cloudflare/workers-types`, because that package's globals conflict with the DOM lib used by the frontend in the single shared `tsconfig.json`. `@cloudflare/workers-types` stays installed as a dev dependency.
- **M0 / Dev API:** `npm run dev` is plain Vite plus a middleware plugin (`apiDevMiddleware`) that loads `src/api/router.ts` through Vite SSR and serves `/api/*`. No wrangler needed locally.
- **M0 / Router location:** `src/api/router.ts` (outside `src/engine`) so the engine stays free of Request/Response concerns.
