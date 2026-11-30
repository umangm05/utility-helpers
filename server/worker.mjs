// Cloudflare Worker entry (wrangler.jsonc "main"). The site is a Worker with
// static assets (dist/), deployed by Workers Builds on every push to master
// (build `npm run build`, deploy `npx wrangler deploy`).
//
// Routing: wrangler.jsonc assets.run_worker_first sends HTML and /api/* here;
// hashed bundles and other static files are served from dist/ without
// invoking the Worker.
//   POST /api/e        anonymous, consent-gated usage events (server/core.mjs)
//   POST /api/suggest  public suggestion form feeding the weekly committee
//   everything else    dist/ via the ASSETS binding, through the EEA/UK/CH
//                      AdSense gate (server/ads-region.mjs)
import { adsRegionGate } from "./ads-region.mjs";
import { handleEvents, handleSuggest, runDailyRetention } from "./core.mjs";
import { d1Stores } from "./d1-store.mjs";
import TOOL_SLUGS from "./tool-slugs.mjs";

const toolSlugs = new Set(TOOL_SLUGS);

const API = {
  "/api/e": (request, stores) => handleEvents(request, stores),
  "/api/suggest": (request, stores, env) =>
    handleSuggest(request, stores, {
      toolSlugs,
      // Used only inside a salted one-way hash (rate-limit bucket), never stored.
      ip: request.headers.get("cf-connecting-ip") || "",
      // Secret, never a fallback: a guessable salt makes the daily IP hash
      // reversible. Unset => core skips the per-client cap and logs a warning.
      salt: env.UH_RL_SALT || "",
    }),
};

const unavailable = () =>
  new Response(null, { status: 503, headers: { "cache-control": "no-store" } });

/**
 * Run one API handler against the D1 binding UH_DB. Without the binding the
 * endpoint answers 503 instead of throwing, and the static site keeps working.
 * Retention runs lazily after the response (at most once per UTC day).
 */
export async function handleApi(handle, request, env, ctx) {
  const db = env.UH_DB;
  if (!db) {
    console.error("uh: UH_DB (D1) binding missing; /api disabled");
    return unavailable();
  }
  const stores = d1Stores(db);
  const res = await handle(request, stores, env);
  ctx.waitUntil(
    runDailyRetention(stores).catch((err) =>
      console.error(JSON.stringify({ retention: "failed", error: String(err) })),
    ),
  );
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const handle = API[new URL(request.url).pathname];
    if (handle) return handleApi(handle, request, env, ctx);
    return adsRegionGate(request, (req) => env.ASSETS.fetch(req));
  },
};
