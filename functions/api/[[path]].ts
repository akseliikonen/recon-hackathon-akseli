import { handleApi, type Env } from "../../src/api/router";

// Cloudflare Pages Function: every /api/* request goes through the shared router.
export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  handleApi(context.request, context.env);
