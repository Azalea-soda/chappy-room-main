-- Unified Plan-B D1 schema proposal
-- Draft only: do not apply to Cloudflare D1 until migration and UI changes are reviewed.
-- Source rows are retained with provenance; the administrator may correct or delete them.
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

-- Original source rows. source_database + source_table + source_record_id
-- identifies the origin; source_record_id is never reused as an operational ID.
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
  revision INTEGER NOT NULL DEFAULT 1,
  imported_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source_database, source_table, source_record_id)
);

CREATE INDEX IF NOT EXISTS idx_legacy_import_review
  ON legacy_import_records (review_status, source_database, source_table);

CREATE INDEX IF NOT EXISTS idx_legacy_import_series_id
  ON legacy_import_records (series, source_record_id);

-- Audit trail: before-images remain available when the administrator edits or deletes
-- an archive row. This does NOT block administrator changes to the source archive.
CREATE TABLE IF NOT EXISTS legacy_import_change_log (
  change_id INTEGER PRIMARY KEY AUTOINCREMENT,
  archive_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('UPDATE', 'DELETE')),
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  changed_by TEXT NOT NULL DEFAULT 'admin',
  old_record_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_legacy_import_change_log_archive
  ON legacy_import_change_log (archive_id, change_id DESC);

CREATE TRIGGER IF NOT EXISTS trg_legacy_import_log_update
BEFORE UPDATE ON legacy_import_records
BEGIN
  INSERT INTO legacy_import_change_log
    (archive_id, action, changed_by, old_record_json)
  VALUES (
    OLD.archive_id,
    'UPDATE',
    'admin',
    json_object(
      'archive_id', OLD.archive_id,
      'source_database', OLD.source_database,
      'source_table', OLD.source_table,
      'source_record_id', OLD.source_record_id,
      'record_kind', OLD.record_kind,
      'series', OLD.series,
      'source_category', OLD.source_category,
      'source_drawer_name', OLD.source_drawer_name,
      'source_content', OLD.source_content,
      'source_status', OLD.source_status,
      'source_created_at', OLD.source_created_at,
      'source_updated_at', OLD.source_updated_at,
      'source_payload_json', OLD.source_payload_json,
      'review_status', OLD.review_status,
      'revision', OLD.revision,
      'imported_at', OLD.imported_at,
      'updated_at', OLD.updated_at
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_legacy_import_log_delete
BEFORE DELETE ON legacy_import_records
BEGIN
  INSERT INTO legacy_import_change_log
    (archive_id, action, changed_by, old_record_json)
  VALUES (
    OLD.archive_id,
    'DELETE',
    'admin',
    json_object(
      'archive_id', OLD.archive_id,
      'source_database', OLD.source_database,
      'source_table', OLD.source_table,
      'source_record_id', OLD.source_record_id,
      'record_kind', OLD.record_kind,
      'series', OLD.series,
      'source_category', OLD.source_category,
      'source_drawer_name', OLD.source_drawer_name,
      'source_content', OLD.source_content,
      'source_status', OLD.source_status,
      'source_created_at', OLD.source_created_at,
      'source_updated_at', OLD.source_updated_at,
      'source_payload_json', OLD.source_payload_json,
      'review_status', OLD.review_status,
      'revision', OLD.revision,
      'imported_at', OLD.imported_at,
      'updated_at', OLD.updated_at
    )
  );
END;

-- Keep a permanent high-water mark: deleting an archive row never frees its ID.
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

-- Review inbox keeps origin and original state, including blank drawer names.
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
