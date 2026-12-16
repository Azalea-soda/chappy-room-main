import sqlite3
from pathlib import Path

schema = Path("workers/planB/schema.unified-draft.sql").read_text(encoding="utf-8")
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
db.executescript(schema)

# Same source ID from different source databases remains distinct.
base = ("mother", "M003", "memory", "M003", "花が好き", "{}", "2026-12-16T00:00:00Z")
for database in ("chappy-memory", "chappy-memory-test"):
    db.execute("""
      INSERT INTO legacy_import_records
      (archive_id, source_database, source_table, source_record_id, record_kind,
       series, source_content, source_payload_json, imported_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (database + ":mother_memories:M003", database, "mother_memories",
          "M003", "memory", "mother", "花が好き", "{}", base[6], base[6]))
assert db.execute("SELECT COUNT(*) FROM legacy_import_records WHERE source_record_id='M003'").fetchone()[0] == 2

# Archive edits and deletions are allowed for the administrator and logged.
db.execute("UPDATE legacy_import_records SET source_content='修正後', revision=revision+1 WHERE archive_id=?",
           ("chappy-memory:mother_memories:M003",))
assert db.execute("SELECT COUNT(*) FROM legacy_import_change_log WHERE action='UPDATE'").fetchone()[0] == 1
db.execute("DELETE FROM legacy_import_records WHERE archive_id=?",
           ("chappy-memory-test:mother_memories:M003",))
assert db.execute("SELECT COUNT(*) FROM legacy_import_change_log WHERE action='DELETE'").fetchone()[0] == 1

# Historical IDs remain reserved even after archive deletion.
assert db.execute("SELECT last_number FROM id_counters WHERE series='mother'").fetchone()[0] == 3
db.execute("""
  INSERT INTO legacy_import_records
  (archive_id, source_database, source_table, source_record_id, record_kind,
   series, source_content, source_payload_json, imported_at, updated_at)
  VALUES ('new-source:M008','new-source','mother_memories','M008','memory',
          'mother','x','{}','now','now')
""")
assert db.execute("SELECT last_number FROM id_counters WHERE series='mother'").fetchone()[0] == 8

# Blank drawer names are accepted for both operational and pending records.
db.execute("""
  INSERT INTO mother_memories
  (id, category, drawer_name, content, created_at, updated_at)
  VALUES ('M009', '出来事・思い出', '', '確認待ち', 'now', 'now')
""")
db.execute("""
  INSERT INTO pending_memory_items
  (id, fingerprint, domain, item_type, content_original, created_at,
   origin_database, origin_table, origin_record_id)
  VALUES ('P001', 'origin:db:table:id', 'mother', 'legacy', '保留', 'now',
          'db', 'mother_memories', 'M010')
""")
print("PASS: schema executes; duplicate source IDs coexist; admin edit/delete are audited; ID high-water survives deletion; blank drawers are accepted.")
