-- Places people have saved with the heart button. One row per person and place.
-- The Worker runs each file in this folder once (worker/database.ts), in name order.
-- Keep them safe to run twice (IF NOT EXISTS), and never edit one that has shipped: add a new file.
CREATE TABLE IF NOT EXISTS saved_places (
  user_id    TEXT NOT NULL,                -- Firebase user ID
  place_id   TEXT NOT NULL,                -- Wikidata ID, e.g. Q30
  kind       TEXT NOT NULL CHECK (kind IN ('country', 'state', 'attraction')),
  name       TEXT NOT NULL,
  longitude  REAL NOT NULL,
  latitude   REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, place_id)
) WITHOUT ROWID;
