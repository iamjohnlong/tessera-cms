import { type Env, handle } from "./edge";

/** The Worker: the zone's default cache, the global fetch and the clock (src/edge.ts). */
export default {
  fetch: (request, env, ctx) =>
    handle(request, env, ctx, { cache: caches.default, fetch: (r) => fetch(r), now: Date.now }),
} satisfies ExportedHandler<Env>;
