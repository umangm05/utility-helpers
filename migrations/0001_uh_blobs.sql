-- Utility Helpers API store (Cloudflare D1, free tier).
-- One key/value table shared by the logical stores (uh-events, uh-suggestions,
-- uh-ratelimit, uh-meta) so server/core.mjs keeps its storage-agnostic
-- interface. Idempotent: the deploy job runs this file on every deploy.
CREATE TABLE IF NOT EXISTS uh_blobs (
  store TEXT NOT NULL,
  key   TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (store, key)
) WITHOUT ROWID;
