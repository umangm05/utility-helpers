// POST /api/suggest — public suggestion form feeding the weekly committee.
import { handleSuggest } from "../../server/core.mjs";
import { pagesHandler } from "../../server/pages.mjs";
import TOOL_SLUGS from "../../server/tool-slugs.mjs";

const toolSlugs = new Set(TOOL_SLUGS);

export const onRequest = pagesHandler((request, stores, env) =>
  handleSuggest(request, stores, {
    toolSlugs,
    // Used only inside a salted one-way hash (rate-limit bucket), never stored.
    ip: request.headers.get("cf-connecting-ip") || "",
    // Secret, never a fallback: a guessable salt makes the daily IP hash
    // reversible. Unset => core skips the per-client cap and logs a warning.
    salt: env.UH_RL_SALT || "",
  }),
);
