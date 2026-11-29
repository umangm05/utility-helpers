// D1 adapter SQL, run against real SQLite (node:sqlite) behind a minimal D1 shim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { handleEvents, pruneStore } from "../core.mjs";
import { d1Stores } from "../d1-store.mjs";

// The subset of the D1 binding API d1-store.mjs uses: prepare().bind().run/first/all.
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../migrations/0001_uh_blobs.sql", import.meta.url), "utf8"));
  return {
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

test("d1 store: set/get/upsert/list/delete are scoped per logical store", async () => {
  const s = d1Stores(fakeD1());
  await s.ratelimit.setJSON("2026-11-21/10/k", { n: 1 });
  await s.ratelimit.setJSON("2026-11-21/10/k", { n: 2 });
  await s.events.setJSON("2026-11-21/10/k", { other: true });
  assert.deepEqual(await s.ratelimit.get("2026-11-21/10/k"), { n: 2 });
  assert.equal(await s.suggestions.get("2026-11-21/10/k"), null);
  assert.deepEqual((await s.ratelimit.list()).blobs, [{ key: "2026-11-21/10/k" }]);
  await s.ratelimit.delete("2026-11-21/10/k");
  assert.equal(await s.ratelimit.get("2026-11-21/10/k"), null);
  assert.deepEqual(await s.events.get("2026-11-21/10/k"), { other: true });
});

test("d1 store: bulk retention keeps the cutoff day and non-day keys", async () => {
  const s = d1Stores(fakeD1());
  const NOW = new Date("2026-11-21T10:00:00Z");
  for (const k of ["2026-08-22/1-a", "2026-08-23/1-b", "2026-11-21/1-c", "notaday"]) await s.events.setJSON(k, {});
  await s.suggestions.setJSON("2020-01-01/1-z", {}); // other store untouched
  assert.equal(await pruneStore(s.events, 90, NOW), 1);
  assert.deepEqual((await s.events.list()).blobs.map((b) => b.key), ["2026-08-23/1-b", "2026-11-21/1-c", "notaday"]);
  assert.deepEqual(await s.suggestions.get("2020-01-01/1-z"), {});
});

test("d1 store: an accepted event batch is readable back", async () => {
  const s = d1Stores(fakeD1());
  const req = new Request("https://utility-helpers.umangmittal.me/api/e", {
    method: "POST",
    headers: { origin: "https://utility-helpers.umangmittal.me" },
    body: JSON.stringify({ v: 1, c: "essential", sid: "a".repeat(24), ev: [{ e: "view", p: "/" }] }),
  });
  assert.equal((await handleEvents(req, s)).status, 204);
  const [{ key }] = (await s.events.list()).blobs;
  assert.deepEqual((await s.events.get(key)).ev, [{ e: "view", p: "/" }]);
});
