-- One row for each device that is signed in. A sign-in cookie only works while
-- its row is here, so a device can be signed out from anywhere.
CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  device       TEXT NOT NULL DEFAULT '',   -- "Chrome on Android"
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX sessions_by_user ON sessions (user_id, last_seen_at);

-- Set when the money went back (refund, or a dispute that was lost).
ALTER TABLE payments ADD COLUMN refunded_at INTEGER;

-- How many times someone fetched a paid file on a day (UTC, days since 1970).
CREATE TABLE downloads (
  user_id TEXT NOT NULL REFERENCES users(id),
  day     INTEGER NOT NULL,
  files   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
