-- Reference only: the Worker creates these tables on first access.
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY, host_token_hash TEXT NOT NULL,
  state_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_attempts (
  key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rooms_expires ON rooms(expires_at);
