CREATE TABLE ranking (
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 1000000),
  time INTEGER NOT NULL,
  ip TEXT,
  play INTEGER
);
CREATE INDEX ranking_order ON ranking (score DESC, time ASC);

CREATE TABLE play_tokens (
  token TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  consumed_by TEXT
);
CREATE INDEX play_tokens_started ON play_tokens (started_at);

CREATE TABLE rate_hits (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  ip TEXT NOT NULL,
  time INTEGER NOT NULL
);
CREATE INDEX rate_hits_lookup ON rate_hits (kind, ip, time);
CREATE INDEX rate_hits_cleanup ON rate_hits (kind, time);

CREATE TABLE offer_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  used INTEGER NOT NULL DEFAULT 0 CHECK (used IN (0, 1)),
  used_at INTEGER,
  ranking_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX offer_inventory ON offer_codes (used, id);

CREATE TABLE offer_claims (
  claim TEXT PRIMARY KEY,
  ranking_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  ip TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  code TEXT,
  redeemed_at INTEGER
);
CREATE INDEX offer_claims_ranking ON offer_claims (ranking_id, code);

-- D1 serializes writers. Assigning a claim and marking its selected code
-- used happen in the same statement, including for concurrent redemptions.
CREATE TRIGGER redeem_offer_code
AFTER UPDATE OF code ON offer_claims
WHEN OLD.code IS NULL AND NEW.code IS NOT NULL
BEGIN
  UPDATE offer_codes SET used = 1, used_at = NEW.redeemed_at, ranking_id = NEW.ranking_id
  WHERE code = NEW.code;
END;

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  csrf TEXT NOT NULL,
  auth_version TEXT NOT NULL,
  last_seen INTEGER NOT NULL,
  flash_type TEXT,
  flash_message TEXT
);
CREATE INDEX admin_session_expiry ON admin_sessions (last_seen);
