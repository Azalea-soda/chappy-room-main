-- Add append-only provenance for formal Plan-B records.
-- Safe to run repeatedly. Existing record IDs and content are never changed.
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

INSERT OR IGNORE INTO record_sources
  (id, domain, record_id, source_kind, source_reference, origin_label, pending_item_id, created_at)
SELECT
  'approval:' || a.pending_item_id,
  a.domain,
  a.record_id,
  COALESCE(NULLIF(p.source_kind, ''), 'unknown'),
  COALESCE(p.source_reference, ''),
  CASE WHEN p.origin_label = '会話から抽出' THEN '会話から自動抽出'
       ELSE COALESCE(NULLIF(p.origin_label, ''), '出所不明') END,
  a.pending_item_id,
  a.applied_at
FROM pending_item_approvals a
JOIN pending_memory_items p ON p.id = a.pending_item_id
WHERE a.domain IN ('mother', 'chappy', 'fixed_rule');
