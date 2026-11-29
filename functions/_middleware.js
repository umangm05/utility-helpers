// Every HTML request: EEA/UK/CH visitors get the AdSense tag removed at the
// edge; site.js loads it only after "Accept all" (see server/ads-region.mjs).
// Static assets skip Functions entirely (public/_routes.json).
import { adsRegionGate } from "../server/ads-region.mjs";

export const onRequest = (context) => adsRegionGate(context.request, (req) => context.next(req));
