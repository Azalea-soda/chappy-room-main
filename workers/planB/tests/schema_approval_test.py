import sqlite3
from pathlib import Path

schema = Path("workers/planB/schema.sql").read_text(encoding="utf-8")
db = sqlite3.connect(":memory:")
db.executescript(schema)

# Confirmed records remain in their own active tables; pending items are separate.
db.execute(
    "INSERT INTO mother_memories (id, category, drawer_name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ("M001", "プロフィール", "家族", "既存の確定記憶", "t0", "t0"),
)
db.execute(
    "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, origin_label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ("P001", "fp-p1", "unknown", "import", "", "", "出所不明の原文", "出所不明", "t1"),
)
assert db.execute("SELECT COUNT(*) FROM mother_memories").fetchone()[0] == 1
assert db.execute("SELECT origin_label FROM pending_memory_items WHERE id='P001'").fetchone()[0] == "出所不明"
assert db.execute("SELECT COUNT(*) FROM pending_item_approvals").fetchone()[0] == 0

# Invalid domain and duplicate fingerprints are rejected/suppressed.
try:
    db.execute(
        "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, content_original, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ("P002", "fp-p2", "wrong-domain", "new", "x", "t2"),
    )
    raise AssertionError("invalid domain was accepted")
except sqlite3.IntegrityError:
    pass

db.execute(
    "INSERT OR IGNORE INTO pending_memory_items (id, fingerprint, domain, item_type, content_original, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ("P003", "fp-p1", "mother", "new", "duplicate fingerprint", "t2"),
)
assert db.execute("SELECT COUNT(*) FROM pending_memory_items WHERE fingerprint='fp-p1'").fetchone()[0] == 1

# Atomic approval: create formal row, ledger row, and status update in one transaction.
db.execute(
    "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ("P004", "fp-p4", "mother", "new", "出来事", "思い出", "承認対象の原文", "t3"),
)
try:
    with db:
        db.execute(
            "INSERT INTO mother_memories (id, category, drawer_name, content, created_at, updated_at, status, pending_item_id) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pending_memory_items WHERE id=? AND status='new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id=?)",
            ("M002", "出来事", "思い出", "承認対象の原文", "t4", "t4", "継続中", "P004", "P004", "P004"),
        )
        db.execute(
            "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pending_memory_items WHERE id=? AND status='new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id=?) AND EXISTS (SELECT 1 FROM mother_memories WHERE id=?)",
            ("P004", "mother", "M002", "new", "t4", "P004", "P004", "M002"),
        )
        db.execute(
            "UPDATE pending_memory_items SET status='registered' WHERE id=? AND status='new' AND EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id=?)",
            ("P004", "P004"),
        )
    assert db.execute("SELECT status FROM pending_memory_items WHERE id='P004'").fetchone()[0] == "registered"
    assert db.execute("SELECT COUNT(*) FROM mother_memories WHERE pending_item_id='P004'").fetchone()[0] == 1
    assert db.execute("SELECT COUNT(*) FROM pending_item_approvals WHERE pending_item_id='P004'").fetchone()[0] == 1
except Exception:
    raise

# Repeating approval is rejected by the pending status/unique ledger, no duplicate formal row.
try:
    with db:
        db.execute(
            "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) VALUES (?, ?, ?, ?, ?)",
            ("P004", "mother", "M003", "new", "t5"),
        )
    raise AssertionError("duplicate approval ledger insert was accepted")
except sqlite3.IntegrityError:
    pass
assert db.execute("SELECT COUNT(*) FROM mother_memories WHERE pending_item_id='P004'").fetchone()[0] == 1

# A failed approval batch rolls back the preceding formal insert.
db.execute(
    "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ("P005", "fp-p5", "mother", "new", "出来事", "思い出", "失敗テスト", "t6"),
)
db.commit()  # Keep the pending row outside the simulated approval transaction.
try:
    with db:
        db.execute(
            "INSERT INTO mother_memories (id, category, drawer_name, content, created_at, updated_at, status, pending_item_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            ("M005", "出来事", "思い出", "失敗テスト", "t6", "t6", "継続中", "P005"),
        )
        db.execute(
            "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) VALUES (?, ?, ?, ?, ?)",
            ("P005", "mother", "M005", "new", "t6"),
        )
        raise RuntimeError("simulate failure before status completion")
except RuntimeError:
    pass
assert db.execute("SELECT COUNT(*) FROM mother_memories WHERE pending_item_id='P005'").fetchone()[0] == 0
assert db.execute("SELECT COUNT(*) FROM pending_item_approvals WHERE pending_item_id='P005'").fetchone()[0] == 0
assert db.execute("SELECT status FROM pending_memory_items WHERE id='P005'").fetchone()[0] == "new"

print("PASS: Plan-B schema, domain separation, provenance default, fingerprint suppression, approval ledger idempotency, and transaction rollback.")


# Domain-specific approval matrix (synthetic SQLite contract test).
# This mirrors the Worker domain-to-table contract; it does not execute the Worker JS.
domain_targets = {
    "mother": "mother_memories",
    "chappy": "chappy_profile",
    "fixed_rule": "fixed_rules",
}

def insert_pending(item_id, fingerprint, domain, content):
    db.execute(
        "INSERT INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, created_at) VALUES (?, ?, ?, 'new', ?, ?, ?, ?)",
        (item_id, fingerprint, domain, "テスト", "テスト用", content, "t7"),
    )

def synthetic_approve_new(item_id, record_id):
    item = db.execute(
        "SELECT domain, item_type, category, drawer_name, content_original, status FROM pending_memory_items WHERE id=?",
        (item_id,),
    ).fetchone()
    if item is None or item[5] != "new":
        return False
    domain, item_type, category, drawer, content, _ = item
    if domain == "unknown" or domain not in domain_targets or item_type not in ("new", "import"):
        return False
    table = domain_targets[domain]
    if domain == "fixed_rule":
        db.execute(
            f"INSERT INTO {table} (id, category, content, created_at, updated_at, status, pending_item_id) VALUES (?, ?, ?, 't8', 't8', '継続中', ?)",
            (record_id, category, content, item_id),
        )
    else:
        db.execute(
            f"INSERT INTO {table} (id, category, drawer_name, content, created_at, updated_at, status, pending_item_id) VALUES (?, ?, ?, ?, 't8', 't8', '継続中', ?)",
            (record_id, category, drawer, content, item_id),
        )
    db.execute(
        "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) VALUES (?, ?, ?, 'new', 't8')",
        (item_id, domain, record_id),
    )
    db.execute("UPDATE pending_memory_items SET status='registered' WHERE id=? AND status='new'", (item_id,))
    return True

# Chappy and fixed_rule each approve only into their own formal destination.
insert_pending("P006", "fp-p6", "chappy", "チャッピー側のテスト候補")
assert synthetic_approve_new("P006", "C900")
assert db.execute("SELECT COUNT(*) FROM chappy_profile WHERE pending_item_id='P006'").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM mother_memories WHERE pending_item_id='P006'").fetchone()[0] == 0
assert db.execute("SELECT domain FROM pending_item_approvals WHERE pending_item_id='P006'").fetchone()[0] == "chappy"

insert_pending("P007", "fp-p7", "fixed_rule", "固定ルール側のテスト候補")
assert synthetic_approve_new("P007", "FR900")
assert db.execute("SELECT COUNT(*) FROM fixed_rules WHERE pending_item_id='P007'").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM chappy_profile WHERE pending_item_id='P007'").fetchone()[0] == 0
assert db.execute("SELECT domain FROM pending_item_approvals WHERE pending_item_id='P007'").fetchone()[0] == "fixed_rule"

# Unknown must not be approved or silently routed into any formal table.
insert_pending("P008", "fp-p8", "unknown", "出所不明のテスト候補")
assert synthetic_approve_new("P008", "M900") is False
assert db.execute("SELECT status FROM pending_memory_items WHERE id='P008'").fetchone()[0] == "new"
assert db.execute("SELECT COUNT(*) FROM pending_item_approvals WHERE pending_item_id='P008'").fetchone()[0] == 0
assert db.execute("SELECT COUNT(*) FROM mother_memories WHERE pending_item_id='P008'").fetchone()[0] == 0
assert db.execute("SELECT COUNT(*) FROM chappy_profile WHERE pending_item_id='P008'").fetchone()[0] == 0
assert db.execute("SELECT COUNT(*) FROM fixed_rules WHERE pending_item_id='P008'").fetchone()[0] == 0

# A target ID found only in another domain must not qualify as a valid target.
# This mirrors the Worker lookup rule: query only the table selected by the pending item's domain.
insert_pending("P009", "fp-p9", "chappy", "別領域IDを狙う候補")

def synthetic_target_exists_in_own_domain(item_id, target_record_id):
    row = db.execute("SELECT domain FROM pending_memory_items WHERE id=?", (item_id,)).fetchone()
    if row is None or row[0] not in domain_targets:
        return False
    target_table = domain_targets[row[0]]
    return db.execute(f"SELECT 1 FROM {target_table} WHERE id=?", (target_record_id,)).fetchone() is not None

assert db.execute("SELECT id FROM mother_memories WHERE id='M001'").fetchone() is not None
assert synthetic_target_exists_in_own_domain("P009", "M001") is False

# Same-domain target remains valid; cross-domain target is not.
db.execute(
    "INSERT INTO chappy_profile (id, category, drawer_name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ("C001", "プロフィール", "基本", "同一領域の既存記録", "t8", "t8"),
)
assert synthetic_target_exists_in_own_domain("P009", "C001") is True

print("PASS: synthetic chappy/fixed_rule approval destinations, unknown rejection contract, and same-domain target isolation.")


# Static contract checks against the actual Worker source.
# These do not execute the Worker or emulate Cloudflare D1; they prevent the
# synthetic SQLite contract above from silently drifting away from the source.
worker_source = (Path(__file__).resolve().parents[1] / "worker.js").read_text(encoding="utf-8")
required_worker_contracts = [
    'if (path === "/admin/pending-memory-items") return await handlePendingMemoryItems(body, env, cors);',
    'if (item.domain === "unknown") return json({ error:',
    'item.domain === "mother" ? "mother_memories"',
    ': item.domain === "chappy" ? "chappy_profile" : "fixed_rules";',
    'if (item.item_type === "new" || item.item_type === "import")',
    'else if (item.item_type === "add" || item.item_type === "correction")',
    'SELECT id FROM " + room.table + " WHERE id = ?',
    'await env.DB.batch(statements)',
    '["reviewed", "ignored"].includes(body.status)',
]
for contract in required_worker_contracts:
    assert contract in worker_source, f"Worker source contract missing: {contract}"

print("PASS: static source contracts match pending route, domain routing, unknown guard, target isolation, atomic batch, and review statuses.")


# Static extraction and authorization contracts against the actual Worker source.
# These assertions guard the confirmed four extraction rules against later drift.
# They do not execute Workers AI, D1, or the deployed Worker.
extract_start = worker_source.index("async function handleMemoryExtract(")
extract_end = worker_source.index("\nasync function ", extract_start + 1)
extract_source = worker_source[extract_start:extract_end]

required_extraction_contracts = [
    "FROM fixed_rules WHERE status = ?",
    "FROM chappy_profile WHERE status = ?",
    "FROM mother_memories WHERE status = ?",
    "FROM pending_memory_items WHERE status = 'new' ORDER BY created_at DESC LIMIT 100",
    "正式な既存記憶",
    "未登録の既存候補とも必ず照合",
    "日常の小さな出来事",
    "本人が実際に話していない感情や理由を推測して作ってはいけません",
    "チャッピーの質問や発言を、お母さん自身の経験・気持ちとして登録してはいけません",
    "既存候補は未承認のまま保持し、AIの判断だけで変更・承認・削除してはいけません",
    "pendingCandidates: candidatesResult.results?.length || 0",
]
for contract in required_extraction_contracts:
    assert contract in extract_source, f"Memory extraction contract missing: {contract}"

# Extraction may insert new pending rows, but must not approve, update, or delete them.
assert "INSERT OR IGNORE INTO pending_memory_items" in extract_source
assert "UPDATE pending_memory_items" not in extract_source
assert "DELETE FROM pending_memory_items" not in extract_source
assert "pending_item_approvals" not in extract_source

# Candidate context is intentionally capped; the prompt must disclose that cap.
assert "全domain・新しい順に最大100件" in extract_source

# CORS must never fall back to wildcard; requests with a disallowed browser Origin are rejected.
assert 'else if (!adminRoute) headers["Access-Control-Allow-Origin"] = "*"' not in worker_source
assert 'if (origin && !cors["Access-Control-Allow-Origin"])' in worker_source
assert 'if (path === "/enroll") return await handleEnroll(body, request, env, cors);' in worker_source

# Enrollment uses its own hashed-IP attempt table and applies a 5-failure / 15-minute lock.
assert 'FROM enroll_attempts WHERE ip_hash = ? AND blocked_until > ?' in worker_source
assert '"INSERT INTO enroll_attempts' in worker_source
assert 'attempts + 1 >= 5' in worker_source
assert 'new Date(now.getTime() + 15 * 60 * 1000)' in worker_source
assert 'hashClientIp(ip, "planb-enroll", env.CHAPPY_ADMIN_PASSWORD)' in worker_source
assert 'hashClientIp(ip, "planb-admin-login", env.CHAPPY_ADMIN_PASSWORD)' in worker_source
assert 'crypto.subtle.importKey(' in worker_source
assert '{ name: "HMAC", hash: "SHA-256" }' in worker_source
assert 'if (!ip) return json(' in worker_source
assert 'CREATE TABLE IF NOT EXISTS enroll_attempts' in schema

# The D1 draft defines enrollment attempts separately from administrator login attempts.
assert db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='enroll_attempts'").fetchone() is not None
db.execute(
    "INSERT INTO enroll_attempts (ip_hash, window_started_at, attempts, blocked_until) VALUES (?, ?, ?, ?)",
    ("hashed-ip", "t9", 5, "t10"),
)
assert db.execute("SELECT attempts FROM enroll_attempts WHERE ip_hash='hashed-ip'").fetchone()[0] == 5

# Exercise the exact D1 upsert used by enrollment: five failures lock for 15 minutes,
# requests during the lock are blocked, and a new window starts after expiry.
attempt_sql = (
    "INSERT INTO enroll_attempts (ip_hash, window_started_at, attempts, blocked_until) "
    "VALUES (?, ?, 1, NULL) ON CONFLICT(ip_hash) DO UPDATE SET "
    "attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END, "
    "blocked_until = CASE WHEN window_started_at <= ? THEN NULL "
    "WHEN attempts + 1 >= 5 THEN ? ELSE blocked_until END, "
    "window_started_at = CASE WHEN window_started_at <= ? THEN ? ELSE window_started_at END"
)
base = "2026-12-15T10:00:00.000Z"
for minute in range(5):
    current = f"2026-12-15T10:{minute:02d}:00.000Z"
    cutoff_time = f"2026-12-15T09:{minute:02d}:00.000Z"
    lock_until = f"2026-12-15T10:{minute + 15:02d}:00.000Z"
    db.execute(
        attempt_sql,
        ("rate-test", current, cutoff_time, cutoff_time, lock_until, cutoff_time, current),
    )
locked = db.execute(
    "SELECT attempts, blocked_until FROM enroll_attempts WHERE ip_hash='rate-test'"
).fetchone()
assert locked[0] == 5
assert locked[1] == "2026-12-15T10:19:00.000Z"
assert db.execute(
    "SELECT blocked_until FROM enroll_attempts WHERE ip_hash=? AND blocked_until > ?",
    ("rate-test", "2026-12-15T10:05:00.000Z"),
).fetchone() is not None
# After expiry, the next failed attempt resets the window to one.
now_after_expiry = "2026-12-15T10:20:00.000Z"
cutoff_after_expiry = "2026-12-15T10:05:00.000Z"
db.execute(
    attempt_sql,
    ("rate-test", now_after_expiry, cutoff_after_expiry, cutoff_after_expiry,
     "2026-12-15T10:35:00.000Z", cutoff_after_expiry, now_after_expiry),
)
reset = db.execute(
    "SELECT attempts, blocked_until, window_started_at FROM enroll_attempts WHERE ip_hash='rate-test'"
).fetchone()
assert reset == (1, None, now_after_expiry)

# Every /admin/* route (except login) is gated by requireAdmin before dispatch.
admin_gate = 'if (path.startsWith("/admin/")) {'
admin_gate_index = worker_source.index(admin_gate)
admin_check = 'if (!await requireAdmin(request, env))'
admin_check_index = worker_source.index(admin_check, admin_gate_index)
pending_route = 'if (path === "/admin/pending-memory-items")'
pending_route_index = worker_source.index(pending_route, admin_gate_index)
assert admin_gate_index < admin_check_index < pending_route_index


# Authentication boundary contracts against the actual Worker source.
# These are static source checks, not live Cloudflare request tests.
device_gate = 'if (path === "/memory-extract" || path === "/memory-candidates" || path === "/speak" || path === "/" || path === "/chat" ||'
device_gate_index = worker_source.index(device_gate)
device_check = 'if (!await requireDevice(request, env))'
device_check_index = worker_source.index(device_check, device_gate_index)
device_dispatches = [
    'if (path === "/memory-candidates") return await handleCandidates(body, env, cors, false);',
    'if (path === "/memory-extract") return await handleMemoryExtract(body, env, cors);',
    'if (path === "/speak") return await handleSpeak(body, env, cors);',
    'if (path === "/" || path === "/chat") return await handleChat(body, env, cors);',
    'return await handleKnowledgeRead(path, env, cors);',
]
for dispatch in device_dispatches:
    dispatch_index = worker_source.index(dispatch, device_gate_index)
    assert device_check_index < dispatch_index, f"Device-authenticated route dispatched before token check: {dispatch}"

# A device token is checked against active D1 registrations; revoked tokens are rejected.
require_device_start = worker_source.index('async function requireDevice(')
require_device_end = worker_source.index('\n}', require_device_start) + 2
require_device_source = worker_source[require_device_start:require_device_end]
assert 'Authorization' in worker_source[worker_source.index('function bearerToken('):worker_source.index('async function requireDevice(')]
assert 'WHERE token_hash = ? AND revoked_at IS NULL' in require_device_source

# Admin login is the password-authenticated entry point; every other /admin/* path
# must pass the expiring server-side admin session check before route dispatch.
admin_login_route = 'if (path === "/admin/login") return await adminLogin(body, request, env, cors);'
assert admin_login_route in worker_source
assert 'WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?' in worker_source
assert admin_gate_index < admin_check_index < pending_route_index

# Enrollment is a separate setup operation protected by the administrator password.
enroll_route = 'if (path === "/enroll") return await handleEnroll(body, request, env, cors);'
assert enroll_route in worker_source
enroll_start = worker_source.index('async function handleEnroll(')
enroll_end = worker_source.index('\n}', enroll_start) + 2
enroll_source = worker_source[enroll_start:enroll_end]
assert 'env.CHAPPY_ADMIN_PASSWORD' in enroll_source
assert 'body.password' in enroll_source

# CORS allowlist is not authentication: absent Origin is not rejected by the
# browser-origin check, so route credentials above must remain mandatory.
assert 'if (origin && !cors["Access-Control-Allow-Origin"])' in worker_source
assert 'const configured = (env.ALLOWED_ORIGINS || "https://azalea-soda.github.io")' in worker_source
assert 'if (allowed) headers["Access-Control-Allow-Origin"] = origin;' in worker_source
assert 'Access-Control-Allow-Origin"] = "*"' not in worker_source

# Preflight must be answered before JSON parsing/auth dispatch, but only after
# disallowed browser origins have been rejected.
origin_guard_index = worker_source.index('if (origin && !cors["Access-Control-Allow-Origin"])')
options_index = worker_source.index('if (request.method === "OPTIONS")')
json_parse_index = worker_source.index('body = await readJson(request);')
assert origin_guard_index < options_index < json_parse_index
assert '"Access-Control-Allow-Methods": "POST, OPTIONS"' in worker_source
assert '"Access-Control-Allow-Headers": "Content-Type, Authorization"' in worker_source

print("PASS: device/admin/enrollment auth boundaries, active-token checks, no-Origin credential boundary, and CORS preflight source contracts.")
