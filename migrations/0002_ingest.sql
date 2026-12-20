-- D1 / SQLite v2. Re-runnable: only CREATE ... IF NOT EXISTS and INSERT OR IGNORE.
CREATE TABLE IF NOT EXISTS schema_version (
 version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
);
INSERT OR IGNORE INTO schema_version VALUES (1,'0001_init',strftime('%Y-%m-%dT%H:%M:%SZ','now'));
-- Import batch per run. batch_id is the idempotency key chosen by DEV.
CREATE TABLE IF NOT EXISTS batches (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 id TEXT NOT NULL UNIQUE,
 run_id TEXT NOT NULL UNIQUE REFERENCES runs(id),
 source_id TEXT NOT NULL REFERENCES sources(id),
 metric TEXT NOT NULL, period TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('staged','verified','rejected')),
 content_sha256 TEXT NOT NULL, raw_sha256 TEXT, source_version TEXT, raw_summary TEXT,
 source_url TEXT NOT NULL, published_at TEXT, fetched_at TEXT NOT NULL,
 rows INTEGER NOT NULL, new_revisions INTEGER NOT NULL DEFAULT 0,
 expected_areas INTEGER, actual_areas INTEGER, expected_total REAL, actual_total REAL,
 created_at TEXT NOT NULL, verified_at TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS batches_metric ON batches(metric,period,status);
-- Per-observation fields not in 0001 (sample size, batch link).
CREATE TABLE IF NOT EXISTS observation_meta (
 metric TEXT NOT NULL, area TEXT NOT NULL, period TEXT NOT NULL, segment TEXT NOT NULL,
 unit TEXT NOT NULL, source_id TEXT NOT NULL, revision INTEGER NOT NULL,
 batch_seq INTEGER NOT NULL REFERENCES batches(seq), sample INTEGER,
 PRIMARY KEY(metric,area,period,segment,unit,source_id,revision)
);
CREATE INDEX IF NOT EXISTS observation_meta_batch ON observation_meta(batch_seq);
-- Expected vs actual publication calendar.
CREATE TABLE IF NOT EXISTS releases (
 source_id TEXT NOT NULL REFERENCES sources(id), metric TEXT NOT NULL, period TEXT NOT NULL,
 expected_at TEXT NOT NULL, published_at TEXT, note TEXT, updated_at TEXT NOT NULL,
 PRIMARY KEY(source_id,metric,period)
);
-- One-time nonces for signed maintenance requests.
CREATE TABLE IF NOT EXISTS nonces (
 nonce TEXT PRIMARY KEY, key_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nonces_expiry ON nonces(expires_at);
-- De-identified audit trail: no IPs, bodies or signatures.
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, key_id TEXT, method TEXT NOT NULL,
 path TEXT NOT NULL, outcome TEXT NOT NULL, detail TEXT
);
INSERT OR IGNORE INTO schema_version VALUES (2,'0002_ingest',strftime('%Y-%m-%dT%H:%M:%SZ','now'));
