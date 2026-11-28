import { handleApi, type Env } from "../../src/api/router";

// Cloudflare Pages Function: every /api/* request goes through the shared router.
// The context is typed locally (the Workers types conflict with the DOM lib in tsconfig).
export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  handleApi(context.request, context.env);
