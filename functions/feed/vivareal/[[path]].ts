import { handler } from "../../_lib/vivareal";

// Rota servida pela Cloudflare Pages Functions.
export const onRequest = (ctx: { request: Request }) => handler(ctx.request);
