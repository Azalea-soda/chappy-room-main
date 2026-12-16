import json
import sqlite3
from pathlib import Path

schema_path = Path("workers/planB/schema.unified-draft.sql")
db = sqlite3.connect(":memory:")
db.executescript(schema_path.read_text(encoding="utf-8"))

# Same legacy ID from separate source databases must coexist.
rows = [
    ("A-M001", "chappy-memory", "mother_memories", "M001", "mother", "好き", "", "花が好き", "継続中", "t1", "t1"),
    ("B-M001", "chappy-memory-test", "mother_memories", "M001", "mother", "好き", "植物", "花や植物が好き", "継続中", "t2", "t2"),
    ("C-C001", "chappy-memory-test", "chappy_profile", "C001", "chappy", "基本", "チャッピーの基本", "名前：チャッピー", "継続中", "t3", "t3"),
    ("D-FR001", "chappy-memory-test", "fixed_rules", "FR001", "fixed", "会話", None, "元のルール文", "継続中", "t4", "t4"),
]
for archive_id, source_db, table, source_id, series, category, drawer, content, status, created, updated in rows:
    payload = {"id": source_id, "category": category, "content": content, "created_at": created, "updated_at": updated, "status": status}
    db.execute("""
      INSERT INTO legacy_import_records
      (archive_id, source_database, source_table, source_record_id, record_kind, series,
       source_category, source_drawer_name, source_content, source_status,
       source_created_at, source_updated_at, source_payload_json, imported_at)
      VALUES (?, ?, ?, ?, 'record', ?, ?, ?, ?, ?, ?, ?, ?, 'now')
    """, (archive_id, source_db, table, source_id, series, category, drawer, content, status, created, updated, json.dumps(payload, ensure_ascii=False)))

assert db.execute("SELECT COUNT(*) FROM legacy_import_records WHERE source_record_id='M001'").fetchone()[0] == 2
assert db.execute("SELECT last_number FROM id_counters WHERE series='mother'").fetchone()[0] == 1
assert db.execute("SELECT last_number FROM id_counters WHERE series='chappy'").fetchone()[0] == 1
assert db.execute("SELECT last_number FROM id_counters WHERE series='fixed'").fetchone()[0] == 1

# Preserve historical high-water marks even if an ID is not promoted.
db.execute("INSERT INTO legacy_import_records (archive_id, source_database, source_table, source_record_id, record_kind, series, source_payload_json, imported_at) VALUES ('A-M019','chappy-memory-test','mother_memories','M019','record','mother','{}','now')")
assert db.execute("SELECT last_number FROM id_counters WHERE series='mother'").fetchone()[0] == 19

# Archive is append-only.
for statement in [
    "UPDATE legacy_import_records SET source_content='changed' WHERE archive_id='A-M001'",
    "DELETE FROM legacy_import_records WHERE archive_id='A-M001'",
]:
    try:
        db.execute(statement)
        raise AssertionError("archive mutation unexpectedly succeeded")
    except sqlite3.IntegrityError:
        pass

# Pending items retain distinct source provenance and permit empty drawer names.
db.execute("""
  INSERT INTO pending_memory_items
  (id, fingerprint, domain, item_type, content_original, origin_label,
   origin_database, origin_table, origin_record_id, original_status,
   original_created_at, original_updated_at, created_at)
  VALUES ('P001','src:old:mother:M001','mother','import','原文','旧D1',
          'chappy-memory','mother_memories','M001','継続中','t1','t1','now')
""")
db.execute("""
  INSERT INTO pending_memory_items
  (id, fingerprint, domain, item_type, content_original, origin_label,
   origin_database, origin_table, origin_record_id, created_at)
  VALUES ('P002','src:new:mother:M001','mother','import','別の原文','新D1',
          'chappy-memory-test','mother_memories','M001','now')
""")
assert db.execute("SELECT COUNT(*) FROM pending_memory_items WHERE origin_record_id='M001'").fetchone()[0] == 2
assert db.execute("SELECT drawer_name FROM pending_memory_items WHERE id='P001'").fetchone()[0] == ""

# Archive link must point to a real archived row; source record ID is not a live ID.
db.execute("""
  INSERT INTO pending_memory_items
  (id, fingerprint, domain, item_type, content_original, legacy_archive_id, created_at)
  VALUES ('P003','src:archive:A-M001','mother','import','花が好き','A-M001','now')
""")
try:
    db.execute("""
      INSERT INTO pending_memory_items
      (id, fingerprint, domain, item_type, content_original, legacy_archive_id, created_at)
      VALUES ('P004','src:archive:missing','mother','import','x','MISSING','now')
    """)
    raise AssertionError("missing archive FK unexpectedly succeeded")
except sqlite3.IntegrityError:
    pass

# Operational records remain separate; empty drawer is allowed for preserved legacy content.
db.execute("INSERT INTO mother_memories (id, category, content, created_at, updated_at) VALUES ('M020','未整理','保留用','t5','t5')")
assert db.execute("SELECT drawer_name FROM mother_memories WHERE id='M020'").fetchone()[0] == ""

print("PASS: unified draft schema; multi-source ID provenance; high-water counters; immutable archive; pending provenance; blank drawer; archive FK; active/archive separation.")
