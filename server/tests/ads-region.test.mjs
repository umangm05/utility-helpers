// node --test server/tests/ — the EEA/UK/CH ad-tag gate (server/ads-region.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSENT_REGIONS, GATE_META, adsRegionGate, gateHtml, needsAdConsent } from "../ads-region.mjs";

const TAG =
  '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1022245151400390" crossorigin="anonymous"></script>';
const PAGE = `<!doctype html><html><head><meta name="google-adsense-account" content="ca-pub-1022245151400390">${TAG}</head><body>hi</body></html>`;

const req = (country, headers = {}) => {
  const r = new Request("https://utility-helpers.umangmittal.me/", { headers });
  if (country !== undefined) Object.defineProperty(r, "cf", { value: { country } });
  return r;
};
const html = (body, extra = {}) => () =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", etag: '"abc"', "cache-control": "public, max-age=0, must-revalidate", ...extra } });

test("region list: EU27 + IS/LI/NO + GB + CH", () => {
  assert.equal(CONSENT_REGIONS.size, 32);
  for (const c of ["DE", "FR", "IE", "NO", "IS", "LI", "GB", "CH"]) assert.equal(needsAdConsent(c), true, c);
  for (const c of ["US", "IN", "CA", "BR", "JP", "AU"]) assert.equal(needsAdConsent(c), false, c);
});

test("fails closed on missing / non-country codes", () => {
  for (const c of [undefined, null, "", "XX", "T1", "de", "DEU"]) assert.equal(needsAdConsent(c), true, String(c));
});

test("gateHtml swaps the exact tag for the gate meta, once", () => {
  const out = gateHtml(PAGE);
  assert.ok(!out.includes("adsbygoogle.js"));
  assert.equal(out.split(GATE_META).length - 1, 1);
  assert.ok(out.includes('name="google-adsense-account"'), "account meta stays for site verification");
  assert.equal(gateHtml("<html><head></head></html>"), null);
});

test("non-consent region: response passes through untouched", async () => {
  const original = html(PAGE)();
  const res = await adsRegionGate(req("US"), () => original);
  assert.equal(res, original);
  assert.ok((await res.text()).includes(TAG));
});

test("consent region: tag removed, validators dropped, private cache", async () => {
  const res = await adsRegionGate(req("DE"), html(PAGE));
  const body = await res.text();
  assert.ok(!body.includes("adsbygoogle.js"));
  assert.ok(body.includes(GATE_META));
  assert.equal(res.headers.get("etag"), null);
  assert.equal(res.headers.get("cache-control"), "private, no-cache");
  assert.equal(res.status, 200);
});

test("consent region: conditional headers stripped so a 304 cannot replay an ungated copy", async () => {
  let seen;
  await adsRegionGate(req("FR", { "if-none-match": '"abc"', "if-modified-since": "x" }), (r) => {
    seen = r;
    return html(PAGE)();
  });
  assert.equal(seen.headers.has("if-none-match"), false);
  assert.equal(seen.headers.has("if-modified-since"), false);
});

test("unknown country (no request.cf) is gated", async () => {
  const body = await (await adsRegionGate(req(undefined), html(PAGE))).text();
  assert.ok(!body.includes("adsbygoogle.js"));
});

test("non-HTML and tagless HTML pass through with status kept", async () => {
  const js = new Response("x", { headers: { "content-type": "application/javascript" } });
  assert.equal(await adsRegionGate(req("DE"), () => js), js);
  const nf = await adsRegionGate(req("DE"), () => new Response("<html>404</html>", { status: 404, headers: { "content-type": "text/html" } }));
  assert.equal(nf.status, 404);
  assert.equal(await nf.text(), "<html>404</html>");
});
