-- Plan-B D1 initial schema
-- Status: draft for isolated/local tests only. Do not apply to any live D1
-- until the exact resource and migration operation are approved.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS device_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mother_memories (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  drawer_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '継続中',
  pending_item_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS chappy_profile (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  drawer_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '継続中',
  pending_item_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS fixed_rules (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '継続中',
  pending_item_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS pending_item_approvals (
  pending_item_id TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS id_counters (
  series TEXT PRIMARY KEY,
  last_number INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  blocked_until TEXT
);

-- Separate failed-attempt tracking for device enrollment; raw IP addresses are never stored.
CREATE TABLE IF NOT EXISTS enroll_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  blocked_until TEXT
);

-- New Plan-B inbox: pending rows are intentionally separate from active
-- conversation tables. Domain is explicit; uncertain origin is not guessed.
CREATE TABLE IF NOT EXISTS pending_memory_items (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL CHECK (domain IN ('mother', 'chappy', 'fixed_rule', 'unknown')),
  item_type TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  drawer_name TEXT NOT NULL DEFAULT '',
  content_original TEXT NOT NULL,
  target_record_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL DEFAULT 'unknown',
  source_reference TEXT NOT NULL DEFAULT '',
  origin_label TEXT NOT NULL DEFAULT '出所不明',
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'registered', 'reviewed', 'ignored'))
);

CREATE INDEX IF NOT EXISTS idx_pending_memory_items_status_created
  ON pending_memory_items (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pending_memory_items_domain_status
  ON pending_memory_items (domain, status);

-- Provenance is stored separately so appends/corrections never erase earlier origins.
CREATE TABLE IF NOT EXISTS record_sources (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL CHECK (domain IN ('mother', 'chappy', 'fixed_rule')),
  record_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_reference TEXT NOT NULL DEFAULT '',
  origin_label TEXT NOT NULL DEFAULT '出所不明',
  pending_item_id TEXT UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_record_sources_record
  ON record_sources (domain, record_id, created_at);

-- Extraction candidates retain the current exact-fingerprint suppression.
CREATE TABLE IF NOT EXISTS memory_candidates (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  drawer_name TEXT NOT NULL,
  content TEXT NOT NULL,
  target_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
);

CREATE INDEX IF NOT EXISTS idx_memory_candidates_status_created
  ON memory_candidates (status, created_at DESC);
