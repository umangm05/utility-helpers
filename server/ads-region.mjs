// Region gate for the AdSense tag (D-UH-ADS-EEA-OWN-CONSENT, 2026-11-29).
//
// The owner chose not to use Google's certified CMP (AdSense "Privacy &
// messaging"). Without it, nothing on the page asks EEA/UK/CH visitors about
// ad cookies, so for those visitors the edge removes Google's tag from the
// HTML and site.js loads it only after "Accept all" in the site's own banner,
// with non-personalised ads requested. Everyone else gets the static build
// unchanged: the standard tag in <head>, which is what AdSense site review sees.
//
// Fail closed: a missing or non-country code (local dev, Tor "T1", unknown
// "XX") is treated as a consent region.

// EU 27 + EEA (IS, LI, NO) + UK + Switzerland.
export const CONSENT_REGIONS = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO",
  "GB", "CH",
]);

export function needsAdConsent(country) {
  if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) return true;
  if (country === "XX" || country === "T1") return true;
  return CONSENT_REGIONS.has(country);
}

// The exact tag Base.astro emits (scripts/check_dist.py asserts it is present,
// unmodified and exactly once on every indexable page).
const AD_TAG =
  /<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-\d+" crossorigin="anonymous"><\/script>/;
export const GATE_META = '<meta name="uh-ads-gate" content="consent">';

/** Remove the AdSense tag from one HTML document and mark the page as gated. */
export function gateHtml(html) {
  if (!AD_TAG.test(html)) return null;
  return html.replace(AD_TAG, GATE_META);
}

const CONDITIONAL = ["if-none-match", "if-modified-since"];

/**
 * Worker HTML path. `next(request)` fetches from the ASSETS binding. For consent regions
 * conditional headers are dropped so a 304 can never replay an ungated copy
 * the browser cached elsewhere; gated responses carry no validators.
 */
export async function adsRegionGate(request, next) {
  const country = request.cf && request.cf.country;
  if (!needsAdConsent(country)) return next(request);

  let req = request;
  if (CONDITIONAL.some((h) => request.headers.has(h))) {
    const headers = new Headers(request.headers);
    for (const h of CONDITIONAL) headers.delete(h);
    req = new Request(request, { headers });
  }
  const res = await next(req);
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;

  const html = await res.text();
  const gated = gateHtml(html); // null on pages without the tag (noindex, 404)
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.delete("last-modified");
  headers.set("cache-control", "private, no-cache");
  return new Response(gated === null ? html : gated, { status: res.status, statusText: res.statusText, headers });
}
