// Cloudflare D1 backend for the key/value interface server/core.mjs expects.
//
// Why D1 and not KV (both free tier): the suggestion rate limit is a
// read-modify-write counter, which needs D1's strong consistency (KV is
// eventually consistent, up to 60s), and D1's free quota is 100k rows written
// per day against KV's 1k writes per day, which usage events would exhaust.
// Retention is one DELETE statement instead of a list + per-key delete loop.
//
// Schema: migrations/0001_uh_blobs.sql.
import {
  STORE_EVENTS,
  STORE_META,
  STORE_RATELIMIT,
  STORE_SUGGESTIONS,
} from "./core.mjs";

const DAY_KEY_GLOB = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]/*";

export function d1Store(db, store) {
  return {
    async setJSON(key, value) {
      await db
        .prepare(
          "INSERT INTO uh_blobs (store, key, value) VALUES (?1, ?2, ?3) " +
            "ON CONFLICT (store, key) DO UPDATE SET value = excluded.value",
        )
        .bind(store, key, JSON.stringify(value))
        .run();
    },
    async get(key) {
      const row = await db
        .prepare("SELECT value FROM uh_blobs WHERE store = ?1 AND key = ?2")
        .bind(store, key)
        .first();
      return row ? JSON.parse(row.value) : null;
    },
    async list() {
      const { results } = await db
        .prepare("SELECT key FROM uh_blobs WHERE store = ?1 ORDER BY key")
        .bind(store)
        .all();
      return { blobs: results.map((r) => ({ key: r.key })) };
    },
    async delete(key) {
      await db.prepare("DELETE FROM uh_blobs WHERE store = ?1 AND key = ?2").bind(store, key).run();
    },
    // Keys are "YYYY-MM-DD/..."; "2026-08-22/x" < "2026-08-23" but
    // "2026-08-23/x" is not, so the cutoff day itself is kept (as pruneStore).
    async deleteDaysBefore(cutoffDay) {
      const res = await db
        .prepare("DELETE FROM uh_blobs WHERE store = ?1 AND key < ?2 AND key GLOB ?3")
        .bind(store, cutoffDay, DAY_KEY_GLOB)
        .run();
      return res.meta?.changes ?? 0;
    },
  };
}

export const d1Stores = (db) => ({
  events: d1Store(db, STORE_EVENTS),
  suggestions: d1Store(db, STORE_SUGGESTIONS),
  ratelimit: d1Store(db, STORE_RATELIMIT),
  meta: d1Store(db, STORE_META),
});
