-- D1 / SQLite v1. Run only on the dedicated housing database.
CREATE TABLE IF NOT EXISTS sources (
 id TEXT PRIMARY KEY, url TEXT NOT NULL, cadence TEXT NOT NULL, description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
 id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id),
 started_at TEXT NOT NULL, ended_at TEXT, status TEXT NOT NULL CHECK(status IN ('running','verified','partial','failed')), detail TEXT
);
CREATE TABLE IF NOT EXISTS observations (
 metric TEXT NOT NULL, area TEXT NOT NULL, period TEXT NOT NULL, segment TEXT NOT NULL,
 unit TEXT NOT NULL, value REAL NOT NULL, source_id TEXT NOT NULL REFERENCES sources(id),
 revision INTEGER NOT NULL CHECK(revision>0), published_at TEXT, fetched_at TEXT NOT NULL,
 run_id TEXT NOT NULL REFERENCES runs(id), quality TEXT NOT NULL CHECK(quality IN ('official','proxy')),
 PRIMARY KEY(metric,area,period,segment,unit,source_id,revision)
);
CREATE TABLE IF NOT EXISTS checks (
 run_id TEXT NOT NULL REFERENCES runs(id), metric TEXT NOT NULL, area TEXT NOT NULL,
 period TEXT NOT NULL, segment TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('ok','pending','missing','proxy','invalid','unavailable')),
 reason TEXT, retry_at TEXT, PRIMARY KEY(run_id,metric,area,period,segment)
);
CREATE INDEX IF NOT EXISTS retry_queue ON checks(status,retry_at);
CREATE TABLE IF NOT EXISTS listing_snapshots (
 source_id TEXT NOT NULL REFERENCES sources(id), listing_key TEXT NOT NULL, day TEXT NOT NULL,
 area TEXT NOT NULL, asking_twd INTEGER, state TEXT NOT NULL, run_id TEXT NOT NULL REFERENCES runs(id),
 PRIMARY KEY(source_id,listing_key,day)
);
