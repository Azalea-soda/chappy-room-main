import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.executescript((root / "schema.sql").read_text(encoding="utf-8"))

db.execute(
    "INSERT INTO mother_memories (id, category, drawer_name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ("M001", "出来事", "花", "青い花を見た", "t1", "t1"),
)
db.execute(
    "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, source_kind, source_reference, origin_label, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ("P001", "fp-1", "mother", "new", "出来事", "花", "青い花を見た", "conversation", "turn-1", "会話から抽出", "t2", "registered"),
)
db.execute(
    "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) VALUES (?, ?, ?, ?, ?)",
    ("P001", "mother", "M001", "new", "t3"),
)
db.commit()

migration = (root / "migrations" / "0002_record_sources.sql").read_text(encoding="utf-8")
db.executescript(migration)
db.executescript(migration)

row = db.execute(
    "SELECT domain, record_id, source_kind, source_reference, origin_label, pending_item_id FROM record_sources"
).fetchone()
assert row == ("mother", "M001", "conversation", "turn-1", "会話から自動抽出", "P001"), row
assert db.execute("SELECT content FROM mother_memories WHERE id='M001'").fetchone()[0] == "青い花を見た"
assert db.execute("SELECT COUNT(*) FROM record_sources WHERE pending_item_id='P001'").fetchone()[0] == 1

db.execute(
    "INSERT INTO record_sources (id, domain, record_id, source_kind, source_reference, origin_label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ("manual-edit-1", "mother", "M001", "manual_edit", "", "手動修正", "t4"),
)
label = db.execute(
    """SELECT CASE
       WHEN SUM(CASE WHEN source_kind='conversation' THEN 1 ELSE 0 END)>0
        AND SUM(CASE WHEN source_kind='manual_edit' THEN 1 ELSE 0 END)>0
         THEN '会話から自動抽出・手動修正'
       WHEN SUM(CASE WHEN source_kind='conversation' THEN 1 ELSE 0 END)>0
         THEN '会話から自動抽出'
       WHEN SUM(CASE WHEN source_kind='manual' THEN 1 ELSE 0 END)>0
         THEN '手動入力'
       WHEN SUM(CASE WHEN origin_label='旧データ移行' THEN 1 ELSE 0 END)>0
         THEN '旧データ移行'
       ELSE '出所不明' END
       FROM record_sources WHERE domain='mother' AND record_id='M001'"""
).fetchone()[0]
assert label == "会話から自動抽出・手動修正", label

try:
    db.execute(
        "INSERT INTO record_sources (id, domain, record_id, source_kind, created_at) VALUES ('bad-domain', 'unknown', 'M002', 'conversation', 't5')"
    )
    raise AssertionError("record_sources accepted an invalid destination domain")
except sqlite3.IntegrityError:
    pass

print("PASS: provenance migration backfills and normalizes source labels, is idempotent, preserves record content, and enforces the three-domain model.")
