// node --test server/tests/ — Worker routing (server/worker.mjs) with a fake
// ASSETS binding and real SQLite behind a minimal D1 shim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import worker from "../worker.mjs";

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../migrations/0001_uh_blobs.sql", import.meta.url), "utf8"));
  return {
    db,
    prepare(sql) {
      const stmt = db.prepare(sql.replace(/\?(\d)/g, "?"));
      let args = [];
      const api = {
        bind: (...a) => { args = a; return api; },
        run: async () => ({ meta: { changes: Number(stmt.run(...args).changes) } }),
        first: async () => stmt.get(...args) ?? null,
        all: async () => ({ results: stmt.all(...args) }),
      };
      return api;
    },
  };
}

const TAG =
  '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1022245151400390" crossorigin="anonymous"></script>';
const assets = { fetch: async () => new Response(`<html><head>${TAG}</head></html>`, { headers: { "content-type": "text/html" } }) };
const ctx = () => { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; };
const BASE = "https://utility-helpers.umangmittal.me";
const withCountry = (req, country) => { Object.defineProperty(req, "cf", { value: { country } }); return req; };

test("POST /api/e stores an event in D1 and answers 204", async () => {
  const d1 = fakeD1();
  const c = ctx();
  const res = await worker.fetch(
    new Request(`${BASE}/api/e`, { method: "POST", body: JSON.stringify({ v: 1, c: "essential", sid: "a".repeat(24), dev: "desktop", ev: [{ e: "view", p: "/" }] }) }),
    { UH_DB: d1, ASSETS: assets }, c);
  await c.done();
  assert.equal(res.status, 204);
  assert.equal(d1.db.prepare("SELECT count(*) n FROM uh_blobs WHERE store = 'uh-events'").get().n, 1);
});

test("POST /api/suggest stores a suggestion and answers 201", async () => {
  const d1 = fakeD1();
  const c = ctx();
  const res = await worker.fetch(
    new Request(`${BASE}/api/suggest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "feature", text: "dark mode please" }) }),
    { UH_DB: d1, ASSETS: assets, UH_RL_SALT: "test-salt" }, c);
  await c.done();
  assert.equal(res.status, 201);
  assert.equal(d1.db.prepare("SELECT count(*) n FROM uh_blobs WHERE store = 'uh-suggestions'").get().n, 1);
});

test("API without the D1 binding answers 503, never throws", async () => {
  const res = await worker.fetch(new Request(`${BASE}/api/e`, { method: "POST", body: "{}" }), { ASSETS: assets }, ctx());
  assert.equal(res.status, 503);
});

test("non-API paths come from ASSETS through the EEA ad gate", async () => {
  const eu = await worker.fetch(withCountry(new Request(`${BASE}/about/`), "DE"), { ASSETS: assets }, ctx());
  assert.ok(!(await eu.text()).includes("adsbygoogle.js"));
  const us = await worker.fetch(withCountry(new Request(`${BASE}/about/`), "US"), { ASSETS: assets }, ctx());
  assert.ok((await us.text()).includes("adsbygoogle.js"));
});
