-- Unified Plan-B D1 schema proposal
-- Draft only: do not apply to Cloudflare D1 until migration and UI changes are reviewed.
-- Original source rows are retained verbatim in legacy_import_records.
-- Operational tables contain only records approved for normal Chappy use.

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
  drawer_name TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '継続中',
  pending_item_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS chappy_profile (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  drawer_name TEXT NOT NULL DEFAULT '',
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

CREATE TABLE IF NOT EXISTS enroll_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  blocked_until TEXT
);

-- Immutable source archive. source_record_id is the original ID, not the
-- operational ID. source_database + source_table + source_record_id is unique.
CREATE TABLE IF NOT EXISTS legacy_import_records (
  archive_id TEXT PRIMARY KEY,
  source_database TEXT NOT NULL,
  source_table TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  record_kind TEXT NOT NULL,
  series TEXT CHECK (series IN ('mother', 'chappy', 'fixed')),
  source_category TEXT,
  source_drawer_name TEXT,
  source_content TEXT,
  source_status TEXT,
  source_created_at TEXT,
  source_updated_at TEXT,
  source_payload_json TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'reviewed', 'promoted', 'ignored')),
  imported_at TEXT NOT NULL,
  UNIQUE (source_database, source_table, source_record_id)
);

CREATE INDEX IF NOT EXISTS idx_legacy_import_review
  ON legacy_import_records (review_status, source_database, source_table);

CREATE INDEX IF NOT EXISTS idx_legacy_import_series_id
  ON legacy_import_records (series, source_record_id);

-- Preserve the highest historical ID when an original row is archived.
-- This prevents a deleted or unpromoted historical ID from being reused.
CREATE TRIGGER IF NOT EXISTS trg_legacy_import_highwater
AFTER INSERT ON legacy_import_records
WHEN NEW.series IS NOT NULL
BEGIN
  INSERT INTO id_counters (series, last_number)
  VALUES (
    NEW.series,
    CAST(SUBSTR(NEW.source_record_id,
      CASE WHEN NEW.series = 'fixed' THEN 3 ELSE 2 END) AS INTEGER)
  )
  ON CONFLICT(series) DO UPDATE SET
    last_number = MAX(last_number, excluded.last_number);
END;

-- The archive is append-only; corrections belong in review/operational records.
CREATE TRIGGER IF NOT EXISTS trg_legacy_import_no_update
BEFORE UPDATE ON legacy_import_records
BEGIN
  SELECT RAISE(ABORT, 'legacy_import_records is immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_legacy_import_no_delete
BEFORE DELETE ON legacy_import_records
BEGIN
  SELECT RAISE(ABORT, 'legacy_import_records is immutable');
END;

-- Review inbox. Provenance and original state survive promotion/review.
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
  origin_database TEXT NOT NULL DEFAULT '',
  origin_table TEXT NOT NULL DEFAULT '',
  origin_record_id TEXT NOT NULL DEFAULT '',
  original_status TEXT NOT NULL DEFAULT '',
  original_created_at TEXT NOT NULL DEFAULT '',
  original_updated_at TEXT NOT NULL DEFAULT '',
  legacy_archive_id TEXT UNIQUE,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'registered', 'reviewed', 'ignored')),
  FOREIGN KEY (legacy_archive_id) REFERENCES legacy_import_records (archive_id)
);

CREATE INDEX IF NOT EXISTS idx_pending_memory_items_status_created
  ON pending_memory_items (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pending_memory_items_domain_status
  ON pending_memory_items (domain, status);

CREATE INDEX IF NOT EXISTS idx_pending_memory_items_origin
  ON pending_memory_items (origin_database, origin_table, origin_record_id);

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
