// POST /api/e — anonymous, consent-gated usage events (see server/core.mjs).
// Same origin as the site, so core's sameOrigin check passes on
// utility-helpers.umangmittal.me (D-UTILITY-HELPERS-CLOUDFLARE-PAGES).
import { handleEvents } from "../../server/core.mjs";
import { pagesHandler } from "../../server/pages.mjs";

export const onRequest = pagesHandler((request, stores) => handleEvents(request, stores));
