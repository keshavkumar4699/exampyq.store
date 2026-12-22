-- ExamPYQ database (Cloudflare D1, SQLite). Times are Unix milliseconds.

CREATE TABLE users (
  id               TEXT PRIMARY KEY,
  google_sub       TEXT NOT NULL UNIQUE,
  email            TEXT NOT NULL,
  name             TEXT NOT NULL DEFAULT '',
  lang             TEXT NOT NULL DEFAULT 'en',
  interest_profile TEXT,               -- JSON, for "For you" shelves later
  created_at       INTEGER NOT NULL
);

CREATE TABLE orders (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES users(id),
  bundle_id           TEXT NOT NULL,   -- e.g. ssc-cgl/tier-1
  amount_paise        INTEGER NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('created','awaiting_payment','paid','expired','failed','refunded')),
  razorpay_order_id   TEXT UNIQUE,
  razorpay_qr_id      TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  qr_image_url        TEXT,
  qr_expires_at       INTEGER,
  created_at          INTEGER NOT NULL,
  checked_at          INTEGER,         -- last time we asked Razorpay about it
  paid_at             INTEGER
);
CREATE INDEX orders_by_user ON orders (user_id, created_at);
CREATE INDEX orders_by_status ON orders (status, created_at);

-- Every Razorpay payment we have seen. Two rows for one order means the
-- buyer paid twice (QR and Checkout): refund the second one.
CREATE TABLE payments (
  razorpay_payment_id TEXT PRIMARY KEY,
  order_id            TEXT NOT NULL REFERENCES orders(id),
  amount_paise        INTEGER NOT NULL,
  method              TEXT,
  source              TEXT NOT NULL,   -- webhook | checkout | reconcile
  created_at          INTEGER NOT NULL
);
CREATE INDEX payments_by_order ON payments (order_id);

CREATE TABLE entitlements (
  user_id    TEXT NOT NULL REFERENCES users(id),
  bundle_id  TEXT NOT NULL,
  order_id   TEXT NOT NULL REFERENCES orders(id),
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, bundle_id)
);

-- "Request this paper" from searches with no results and coming-soon bundles.
CREATE TABLE paper_requests (
  normalised_query  TEXT PRIMARY KEY,
  sample_query      TEXT NOT NULL,
  lang              TEXT NOT NULL DEFAULT 'en',
  count             INTEGER NOT NULL DEFAULT 1,
  last_requested_at INTEGER NOT NULL
);
