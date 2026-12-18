import { resolveExistingDrawerName } from "./drawer-name.js";

/**
 * Chappy Plan-B Worker — isolated implementation for the Chappy app.
 * Source-only; local synthetic verification; not deployed.
 * Live Cloudflare runtime, D1 migration, admin-page cutover, and deployment
 * remain separate release gates requiring explicit approval.
 */

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

const ACTIVE_STATUS = "継続中";
const MAX_BODY_BYTES = 256_000;
const CHAT_MODEL = "openai/gpt-oss-120b";

function json(data, status = 200, cors = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...cors },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const configured = (env.ALLOWED_ORIGINS || "https://azalea-soda.github.io")
    .split(",").map((item) => item.trim()).filter(Boolean);
  const allowed = configured.includes(origin);
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
  };
  if (allowed) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function normalizePath(pathname) {
  return pathname.replace(/\/+$/, "") || "/";
}

async function readJson(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY_BYTES) throw new Error("REQUEST_TOO_LARGE");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new Error("REQUEST_TOO_LARGE");
  }
  try {
    return JSON.parse(raw || "{}");
  } catch {
    throw new Error("INVALID_JSON");
  }
}

function validText(value, max = 10_000) {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max;
}

async function hashClientIp(ip, purpose, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(purpose + ":" + ip),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function bearerToken(request) {
  const value = request.headers.get("Authorization") || "";
  if (!value.startsWith("Bearer ")) return "";
  return value.slice(7).trim();
}

async function requireDevice(request, env) {
  const token = bearerToken(request);
  if (!token) return false;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT id FROM device_tokens WHERE token_hash = ? AND revoked_at IS NULL",
  ).bind(tokenHash).first();
  return Boolean(row);
}

async function handleEnroll(body, request, env, cors) {
  if (!validText(env.CHAPPY_ADMIN_PASSWORD, 1024)) {
    return json({ error: "管理者パスワードが未設定です" }, 500, cors);
  }

  // Limit failed enrollment-password attempts per client IP without storing the raw IP.
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return json({ error: "接続元を確認できないため端末登録を停止しました" }, 503, cors);
  const ipHash = await hashClientIp(ip, "planb-enroll", env.CHAPPY_ADMIN_PASSWORD);
  const now = new Date();
  const timestamp = now.toISOString();
  const cutoff = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const blocked = await env.DB.prepare(
    "SELECT blocked_until FROM enroll_attempts WHERE ip_hash = ? AND blocked_until > ?",
  ).bind(ipHash, timestamp).first();
  if (blocked) return json({ error: "端末登録の入力回数が上限に達しました。15分後にもう一度お試しください" }, 429, cors);

  const supplied = typeof body.password === "string" ? body.password : "";
  const suppliedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(supplied)));
  const expectedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.CHAPPY_ADMIN_PASSWORD)));
  let diff = 0;
  for (let i = 0; i < suppliedHash.length; i++) diff |= suppliedHash[i] ^ expectedHash[i];

  if (diff !== 0 || typeof body.password !== "string") {
    const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "INSERT INTO enroll_attempts (ip_hash, window_started_at, attempts, blocked_until) VALUES (?, ?, 1, NULL) ON CONFLICT(ip_hash) DO UPDATE SET attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END, blocked_until = CASE WHEN window_started_at <= ? THEN NULL WHEN attempts + 1 >= 5 THEN ? ELSE blocked_until END, window_started_at = CASE WHEN window_started_at <= ? THEN ? ELSE window_started_at END",
    ).bind(ipHash, timestamp, cutoff, cutoff, blockedUntil, cutoff, timestamp).run();
    const row = await env.DB.prepare("SELECT blocked_until FROM enroll_attempts WHERE ip_hash = ?").bind(ipHash).first();
    const limited = Boolean(row?.blocked_until && row.blocked_until > timestamp);
    return json({ error: limited ? "端末登録の入力回数が上限に達しました。15分後にもう一度お試しください" : "管理者パスワードが違います" }, limited ? 429 : 401, cors);
  }

  await env.DB.prepare("DELETE FROM enroll_attempts WHERE ip_hash = ?").bind(ipHash).run();
  const token = createToken();
  const tokenHash = await sha256(token);
  const label = validText(body.label, 100) ? body.label.trim() : "チャッピー端末";
  await env.DB.prepare(
    "INSERT INTO device_tokens (id, token_hash, created_at, revoked_at, label) VALUES (?, ?, ?, NULL, ?)",
  ).bind(crypto.randomUUID(), tokenHash, new Date().toISOString(), label).run();

  return json({
    success: true,
    token,
    message: "端末登録が完了しました",
  }, 200, cors);
}

const READ_ROUTES = {
  "/fixed-rules": {
    table: "fixed_rules",
    responseKey: "fixedRules",
    where: "WHERE status = ?",
    bindings: [ACTIVE_STATUS],
    columns: "id, category, content, created_at, updated_at, status",
  },
  "/memories": {
    table: "mother_memories",
    responseKey: "memories",
    where: "",
    bindings: [],
    columns: "id, category, drawer_name, content, created_at, updated_at, status",
  },
  "/chappy-profile": {
    table: "chappy_profile",
    responseKey: "profile",
    where: "",
    bindings: [],
    columns: "id, category, drawer_name, content, created_at, updated_at, status",
  },
};

async function handleKnowledgeRead(path, env, cors) {
  const route = READ_ROUTES[path];
  if (!route) return json({ error: "Not found" }, 404, cors);
  const sql = `SELECT ${route.columns} FROM ${route.table} ${route.where} ORDER BY created_at ASC`;
  const statement = env.DB.prepare(sql);
  const result = route.bindings.length
    ? await statement.bind(...route.bindings).all()
    : await statement.all();
  return json({ success: true, [route.responseKey]: result.results || [] }, 200, cors);
}

function toGroqMessages(contents) {
  if (!Array.isArray(contents)) return [];
  return contents.map((item) => {
    const role = item?.role === "model" ? "assistant"
      : item?.role === "system" ? "system" : "user";
    const content = Array.isArray(item?.parts)
      ? item.parts.map((part) => typeof part?.text === "string" ? part.text : "").join("")
      : "";
    return { role, content };
  }).filter((item) => item.content.trim());
}

async function handleChat(body, env, cors) {
  if (env.CHAPPY_LOCAL_ONLY === "true") {
    return json({ error: "ローカル検証中のため外部チャット通信は停止しています" }, 503, cors);
  }
  if (!validText(env.GROQ_API_KEY, 4096)) {
    return json({ error: "GROQ_API_KEYが未設定です" }, 500, cors);
  }
  const messages = toGroqMessages(body.contents);
  if (!messages.length) return json({ error: "送信するメッセージがありません" }, 400, cors);

  const stream = body.stream === true;
  const upstream = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages,
      reasoning_effort: "low",
      include_reasoning: false,
      stream,
    }),
  });

  if (!upstream.ok) {
    const text = await upstream.text();
    let details;
    try { details = JSON.parse(text); } catch { details = { error: "Upstream request failed" }; }
    return json({ error: "Groq API Error", status: upstream.status, details }, upstream.status, cors);
  }

  if (stream) {
    if (!upstream.body) return json({ error: "Groqからストリーミング本文を受信できませんでした" }, 502, cors);
    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }

  const data = await upstream.json();
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) return json({ error: "Groqの返答が空でした" }, 502, cors);
  return json({
    candidates: [{
      content: { parts: [{ text: reply }], role: "model" },
      finishReason: "STOP",
    }],
  }, 200, cors);
}


const ADMIN_ROOMS = {
  mother_memories: { table: "mother_memories", domain: "mother", series: "mother", prefix: "M", drawer: true, offset: 2 },
  chappy_profile: { table: "chappy_profile", domain: "chappy", series: "chappy", prefix: "C", drawer: true, offset: 2 },
  fixed_rules: { table: "fixed_rules", domain: "fixed_rule", series: "fixed", prefix: "FR", drawer: false, offset: 3 },
};

async function requireAdmin(request, env) {
  const token = bearerToken(request);
  if (!token) return false;
  let diagnosticStage = "token-hash";
  try {
    const tokenHash = await sha256(token);
    diagnosticStage = "admin-session-query";
    return await env.DB.prepare(
      "SELECT id FROM admin_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?",
    ).bind(tokenHash, new Date().toISOString()).first();
  } catch (error) {
    // Detailed stage is exposed only in the isolated local Plan-B harness.
    if (env.CHAPPY_LOCAL_ONLY === "true") {
      throw new Error("requireAdmin " + diagnosticStage + ": " + String(error?.message || error).slice(0, 300));
    }
    throw error;
  }
}

async function adminLogin(body, request, env, cors) {
  if (!validText(env.CHAPPY_ADMIN_PASSWORD, 1024)) {
    return json({ error: "管理者パスワードが未設定です" }, 500, cors);
  }
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return json({ error: "接続元を確認できないため管理者ログインを停止しました" }, 503, cors);
  const ipHash = await hashClientIp(ip, "planb-admin-login", env.CHAPPY_ADMIN_PASSWORD);
  const now = new Date();
  const timestamp = now.toISOString();
  const cutoff = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const blocked = await env.DB.prepare(
    "SELECT blocked_until FROM admin_login_attempts WHERE ip_hash = ? AND blocked_until > ?",
  ).bind(ipHash, timestamp).first();
  if (blocked) return json({ error: "入力回数が上限に達しました。15分後にもう一度お試しください" }, 429, cors);

  const supplied = typeof body.password === "string" ? body.password : "";
  const suppliedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(supplied)));
  const expectedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.CHAPPY_ADMIN_PASSWORD)));
  let diff = 0;
  for (let i = 0; i < suppliedHash.length; i++) diff |= suppliedHash[i] ^ expectedHash[i];

  if (diff === 0 && typeof body.password === "string") {
    await env.DB.prepare("DELETE FROM admin_login_attempts WHERE ip_hash = ?").bind(ipHash).run();
    const token = createToken();
    const expiresAt = new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "INSERT INTO admin_sessions (id, token_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)",
    ).bind(crypto.randomUUID(), await sha256(token), timestamp, expiresAt).run();
    return json({ success: true, adminToken: token, expiresAt }, 200, cors);
  }

  const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO admin_login_attempts (ip_hash, window_started_at, attempts, blocked_until) VALUES (?, ?, 1, NULL) ON CONFLICT(ip_hash) DO UPDATE SET attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END, blocked_until = CASE WHEN window_started_at <= ? THEN NULL WHEN attempts + 1 >= 5 THEN ? ELSE blocked_until END, window_started_at = CASE WHEN window_started_at <= ? THEN ? ELSE window_started_at END",
  ).bind(ipHash, timestamp, cutoff, cutoff, blockedUntil, cutoff, timestamp).run();
  const row = await env.DB.prepare("SELECT blocked_until FROM admin_login_attempts WHERE ip_hash = ?").bind(ipHash).first();
  const limited = Boolean(row?.blocked_until && row.blocked_until > timestamp);
  return json({ error: limited ? "入力回数が上限に達しました。15分後にもう一度お試しください" : "管理者パスワードが違います" }, limited ? 429 : 401, cors);
}

async function nextRecordId(room, env) {
  await env.DB.prepare("INSERT OR IGNORE INTO id_counters (series, last_number) SELECT ?, COALESCE(MAX(CAST(SUBSTR(id, ?) AS INTEGER)), 0) FROM " + room.table)
    .bind(room.series, room.offset).run();
  const row = await env.DB.prepare(
    "UPDATE id_counters SET last_number = last_number + 1 WHERE series = ? RETURNING last_number",
  ).bind(room.series).first();
  if (!row) throw new Error("ID採番に失敗しました");
  return room.prefix + String(row.last_number).padStart(3, "0");
}

async function handleAdminRecords(body, env, cors) {
  const room = ADMIN_ROOMS[body.room];
  if (!room) return json({ error: "管理対象が正しくありません" }, 400, cors);
  const table = room.table;
  const hasDrawer = room.drawer;
  if (body.action === "list") {
    const columns = hasDrawer
      ? "r.id, r.category, r.drawer_name, r.content, r.created_at, r.updated_at, r.status"
      : "r.id, r.category, r.content, r.created_at, r.updated_at, r.status";
    const origin = `(SELECT CASE
      WHEN SUM(CASE WHEN source_kind = 'conversation' THEN 1 ELSE 0 END) > 0
       AND SUM(CASE WHEN source_kind = 'manual_edit' THEN 1 ELSE 0 END) > 0
        THEN '会話から自動抽出・手動修正'
      WHEN SUM(CASE WHEN source_kind = 'conversation' THEN 1 ELSE 0 END) > 0
        THEN '会話から自動抽出'
      WHEN SUM(CASE WHEN source_kind = 'manual' THEN 1 ELSE 0 END) > 0
        THEN '手動入力'
      WHEN SUM(CASE WHEN origin_label = '旧データ移行' THEN 1 ELSE 0 END) > 0
        THEN '旧データ移行'
      ELSE '出所不明'
    END FROM record_sources WHERE domain = ? AND record_id = r.id) AS origin_label`;
    const order = hasDrawer ? "r.category ASC, r.drawer_name ASC, r.created_at ASC" : "r.created_at ASC";
    const result = await env.DB.prepare("SELECT " + columns + ", " + origin + " FROM " + table + " r ORDER BY " + order)
      .bind(room.domain).all();
    return json({ success: true, records: result.results || [] }, 200, cors);
  }
  if (body.action === "create") {
    if (!validText(body.category, 100) || (hasDrawer && !validText(body.drawer_name, 200)) || !validText(body.content)) {
      return json({ error: "大分類・引き出し名・内容が正しくありません" }, 400, cors);
    }
    const id = await nextRecordId(room, env);
    const timestamp = new Date().toISOString();
    const statement = hasDrawer
      ? env.DB.prepare("INSERT INTO " + table + " (id, category, drawer_name, content, created_at, updated_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, body.category.trim(), body.drawer_name.trim(), body.content.trim(), timestamp, timestamp, ACTIVE_STATUS)
      : env.DB.prepare("INSERT INTO " + table + " (id, category, content, created_at, updated_at, status) VALUES (?, ?, ?, ?, ?, ?)").bind(id, body.category.trim(), body.content.trim(), timestamp, timestamp, ACTIVE_STATUS);
    const source = env.DB.prepare(
      "INSERT INTO record_sources (id, domain, record_id, source_kind, source_reference, origin_label, pending_item_id, created_at) VALUES (?, ?, ?, 'manual', '', '手動入力', NULL, ?)",
    ).bind(crypto.randomUUID(), room.domain, id, timestamp);
    await env.DB.batch([statement, source]);
    return json({ success: true, id }, 200, cors);
  }
  if (body.action === "update") {
    if (!validText(body.id, 100) || !validText(body.category, 100) || (hasDrawer && !validText(body.drawer_name, 200)) || !validText(body.content)) {
      return json({ error: "ID・大分類・引き出し名・内容が正しくありません" }, 400, cors);
    }
    const timestamp = new Date().toISOString();
    const statement = hasDrawer
      ? env.DB.prepare("UPDATE " + table + " SET category = ?, drawer_name = ?, content = ?, updated_at = ? WHERE id = ?").bind(body.category.trim(), body.drawer_name.trim(), body.content.trim(), timestamp, body.id)
      : env.DB.prepare("UPDATE " + table + " SET category = ?, content = ?, updated_at = ? WHERE id = ?").bind(body.category.trim(), body.content.trim(), timestamp, body.id);
    const source = env.DB.prepare(
      "INSERT INTO record_sources (id, domain, record_id, source_kind, source_reference, origin_label, pending_item_id, created_at) SELECT ?, ?, ?, 'manual_edit', '', '手動修正', NULL, ? WHERE EXISTS (SELECT 1 FROM " + table + " WHERE id = ?)",
    ).bind(crypto.randomUUID(), room.domain, body.id, timestamp, body.id);
    const results = await env.DB.batch([statement, source]);
    const changes = results[0]?.meta?.changes ?? 0;
    return changes ? json({ success: true, changes }, 200, cors) : json({ error: "指定された記録がありません" }, 404, cors);
  }
  if (body.action === "append") {
    if (!validText(body.id, 100) || !validText(body.content)) return json({ error: "IDまたは追加内容が正しくありません" }, 400, cors);
    const timestamp = new Date().toISOString();
    const update = env.DB.prepare("UPDATE " + table + " SET content = content || ? || ?, updated_at = ? WHERE id = ?")
      .bind("\n", body.content.trim(), timestamp, body.id);
    const source = env.DB.prepare(
      "INSERT INTO record_sources (id, domain, record_id, source_kind, source_reference, origin_label, pending_item_id, created_at) SELECT ?, ?, ?, 'manual_edit', '', '手動修正', NULL, ? WHERE EXISTS (SELECT 1 FROM " + table + " WHERE id = ?)",
    ).bind(crypto.randomUUID(), room.domain, body.id, timestamp, body.id);
    const results = await env.DB.batch([update, source]);
    const changes = results[0]?.meta?.changes ?? 0;
    return changes ? json({ success: true }, 200, cors) : json({ error: "指定された記録がありません" }, 404, cors);
  }
  if (body.action === "status") {
    if (!validText(body.id, 100) || !["継続中", "終了", "取り消し"].includes(body.status)) return json({ error: "IDまたは状態が正しくありません" }, 400, cors);
    const result = await env.DB.prepare("UPDATE " + table + " SET status = ?, updated_at = ? WHERE id = ?")
      .bind(body.status, new Date().toISOString(), body.id).run();
    const changes = result.meta?.changes ?? 0;
    return changes ? json({ success: true, changes }, 200, cors) : json({ error: "指定された記録がありません" }, 404, cors);
  }
  if (body.action === "delete") {
    if (!validText(body.id, 100)) return json({ error: "IDが正しくありません" }, 400, cors);
    const removeRecord = env.DB.prepare("DELETE FROM " + table + " WHERE id = ?").bind(body.id);
    const removeSources = env.DB.prepare(
      "DELETE FROM record_sources WHERE domain = ? AND record_id = ? AND NOT EXISTS (SELECT 1 FROM " + table + " WHERE id = ?)",
    ).bind(room.domain, body.id, body.id);
    const results = await env.DB.batch([removeRecord, removeSources]);
    const changes = results[0]?.meta?.changes ?? 0;
    return changes ? json({ success: true, changes }, 200, cors) : json({ error: "指定された記録がありません" }, 404, cors);
  }
  return json({ error: "不明な操作です" }, 400, cors);
}


async function handleCandidates(body, env, cors, admin = false) {
  if (body.action === "list") {
    // The mother-facing conversation may use only pending mother/chappy items.
    // Pending fixed rules and unknown-origin items remain admin-only until reviewed.
    const sql = admin
      ? "SELECT id, type, category, drawer_name, content, target_id, reason, created_at, status FROM memory_candidates WHERE status = 'new' ORDER BY created_at DESC LIMIT 200"
      : "SELECT id, domain, item_type AS type, category, drawer_name, content_original AS content, target_record_id AS target_id, reason, source_kind, origin_label, created_at FROM pending_memory_items WHERE status = 'new' AND domain IN ('mother', 'chappy') ORDER BY created_at DESC LIMIT 100";
    const result = await env.DB.prepare(sql).all();
    return json({ success: true, candidates: result.results || [] }, 200, cors);
  }
  if (!admin) return json({ error: "不明な操作です" }, 400, cors);
  if (body.action === "status") {
    if (!validText(body.id, 100) || !["registered", "reviewed", "ignored"].includes(body.status)) {
      return json({ error: "候補IDまたは状態が正しくありません" }, 400, cors);
    }
    const result = await env.DB.prepare("UPDATE memory_candidates SET status = ? WHERE id = ? AND status = 'new'")
      .bind(body.status, body.id).run();
    const changes = result.meta?.changes ?? 0;
    return changes ? json({ success: true }, 200, cors) : json({ error: "候補が見つからないか、既に確認済みです" }, 404, cors);
  }
  if (body.action === "delete") {
    if (!validText(body.id, 100)) return json({ error: "候補IDが正しくありません" }, 400, cors);
    const result = await env.DB.prepare("DELETE FROM memory_candidates WHERE id = ? AND status = 'new'").bind(body.id).run();
    const changes = result.meta?.changes ?? 0;
    return changes ? json({ success: true }, 200, cors) : json({ error: "候補が見つかりません" }, 404, cors);
  }
  return json({ error: "不明な操作です" }, 400, cors);
}




async function handleSpeak(body, env, cors) {
  if (env.CHAPPY_LOCAL_ONLY === "true") {
    return json({ success: false, error: "ローカル検証中のため音声合成への外部通信は停止しています" }, 503, cors);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 500) {
    return json({ success: false, error: "Text is required or too long" }, 400, cors);
  }

  const started = Date.now();
  const synthesisUrl = "https://api.tts.quest/v3/voicevox/synthesis";

  let synthesisResponse;
  let result = {};
  let retryCount = 0;
  let apiFetchMs = 0;

  for (let attempt = 0; attempt <= 2; attempt++) {
    const fetchStarted = Date.now();
    synthesisResponse = await fetch(synthesisUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Cache-Control": "no-store",
      },
      body: new URLSearchParams({ speaker: "3", text }),
    });
    apiFetchMs += Date.now() - fetchStarted;
    try {
      result = await synthesisResponse.json();
    } catch {
      result = {};
    }

    if (synthesisResponse.status !== 429 || result.success || attempt === 2) break;
    const retry = Number(
      result.retryAfter || synthesisResponse.headers.get("Retry-After") || 3
    );
    const waitSeconds = Math.min(
      Math.max(Math.ceil(Number.isFinite(retry) ? retry : 3), 1),
      8
    );
    retryCount++;
    await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000));
  }

  if (!synthesisResponse?.ok || !result.success) {
    return json({
      success: false,
      error: "VOICEVOX synthesis failed",
      retryAfter: result.retryAfter || null,
      retryCount,
    }, synthesisResponse?.status === 429 ? 429 : 502, cors);
  }

  const speakerName = result.speakerName || "";
  if (!speakerName.includes("ずんだもん") || !speakerName.includes("ノーマル")) {
    return json({ success: false, error: "Unexpected speaker" }, 502, cors);
  }

  const audioUrl = result.mp3StreamingUrl || result.mp3DownloadUrl;
  if (!audioUrl) {
    return json({ success: false, error: "Audio URL was not returned" }, 502, cors);
  }

  let parsedAudioUrl;
  try {
    parsedAudioUrl = new URL(audioUrl);
  } catch {
    return json({ success: false, error: "Invalid audio URL" }, 502, cors);
  }

  // Only HTTPS TTS Quest subdomains are accepted; credentials and custom ports are forbidden.
  if (
    parsedAudioUrl.protocol !== "https:" ||
    !parsedAudioUrl.hostname.endsWith(".tts.quest") ||
    parsedAudioUrl.username ||
    parsedAudioUrl.password ||
    (parsedAudioUrl.port && parsedAudioUrl.port !== "443")
  ) {
    return json({ success: false, error: "Unexpected audio host" }, 502, cors);
  }

  // Do not follow redirects: the browser must never receive an external URL,
  // and an unexpected redirect must not turn this proxy into an open fetcher.
  const audioFetchStarted = Date.now();
  let audioResponse;
  try {
    audioResponse = await fetch(parsedAudioUrl.toString(), {
      headers: { Accept: "audio/mpeg, application/octet-stream" },
      redirect: "manual",
    });
  } catch {
    return json({ success: false, error: "Audio retrieval failed" }, 502, cors);
  }
  const audioFetchMs = Date.now() - audioFetchStarted;

  if (!audioResponse.ok || audioResponse.status >= 300) {
    return json({ success: false, error: "Audio retrieval failed" }, 502, cors);
  }

  const upstreamType = (audioResponse.headers.get("Content-Type") || "")
    .split(";")[0].trim().toLowerCase();
  if (upstreamType !== "audio/mpeg" && upstreamType !== "application/octet-stream") {
    return json({ success: false, error: "Unexpected audio content type" }, 502, cors);
  }
  if (!audioResponse.body) {
    return json({ success: false, error: "Audio data was empty" }, 502, cors);
  }

  // Stream audio bytes through Plan-B. Do not persist the audio or return its source URL.
  return new Response(audioResponse.body, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Server-Timing": `tts;dur=${apiFetchMs}, audio;dur=${audioFetchMs}, total;dur=${Date.now() - started}`,
      "X-Chappy-Retry-Count": String(retryCount),
    },
  });
}

function parseModelJson(raw) {
  const candidates = [raw, raw.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim()];
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(raw.slice(first, last + 1));
  for (const candidate of candidates) {
    try { return JSON.parse(candidate); } catch {}
  }
  return null;
}

async function handleMemoryExtract(body, env, cors) {
  if (env.CHAPPY_LOCAL_ONLY === "true") {
    return json({ error: "ローカル検証中のため記憶抽出AIへの外部通信は停止しています", modelCalled: false, d1WritePerformed: false }, 503, cors);
  }
  if (!validText(body.conversation, 12000)) {
    return json({ error: "記憶抽出の対象となる会話文がありません（12,000文字以内）", modelCalled: false, d1WritePerformed: false }, 400, cors);
  }
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "Workers AI binding（AI）が利用できません", modelCalled: false, d1WritePerformed: false }, 503, cors);
  }

  const [rulesResult, profileResult, memoriesResult, candidatesResult] = await Promise.all([
    env.DB.prepare("SELECT id, category, content FROM fixed_rules WHERE status = ? ORDER BY created_at ASC").bind(ACTIVE_STATUS).all(),
    env.DB.prepare("SELECT id, category, drawer_name, content FROM chappy_profile WHERE status = ? ORDER BY created_at ASC").bind(ACTIVE_STATUS).all(),
    env.DB.prepare("SELECT id, category, drawer_name, content FROM mother_memories WHERE status = ? ORDER BY created_at ASC").bind(ACTIVE_STATUS).all(),
    env.DB.prepare("SELECT id, domain, item_type, category, drawer_name, content_original, target_record_id, reason, origin_label FROM pending_memory_items WHERE status = 'new' ORDER BY created_at DESC LIMIT 100").all(),
  ]);

  const systemPrompt = [
    "あなたは会話内容から、後の会話にも役立つ記憶候補を抽出する補助AIです。会話の文脈を守り、推測で事実を補わず、本人が話した内容だけを候補にしてください。",
    "必ずJSONのみで返答し、形式は { \"items\": [{ \"domain\": \"mother|chappy|fixed_rule|unknown\", \"item_type\": \"new|add|correction|duplicate|confirm|import\", \"category\": \"大分類\", \"drawer_name\": \"引き出し名\", \"content_original\": \"確認できる事実\", \"target_record_id\": null, \"reason\": \"短い理由\" }] } です。該当なしなら { \"items\": [] } としてください。候補は最大30件です。",
    "domainは、お母さん本人の情報・経験ならmother、チャッピー自身の情報ならchappy、今後も守る規則ならfixed_rule、出所や分類を判断できない場合はunknownにしてください。迷ったらunknownにして決めつけないでください。",
    "固定ルールと既存の正式記憶を必ず照合し、大分類を勝手に増やさないでください。既存の正式記憶を候補に格下げしたり、承認なしに変更したりしてはいけません。",
    "正式な記憶だけでなく、未登録の既存候補とも必ず照合してください。同じ内容の候補を再作成しないでください。未登録候補のIDをtarget_record_idに入れてはいけません。未登録候補に対する明確な新しい訂正発言があれば、旧候補を自動変更せず、最新の本人発言を新しい確認候補として提示し、理由に既存候補との関係を短く記してください。",
    "item_typeは、new=新しい候補、add=同じ正式記憶への情報追加、correction=正式記憶の訂正候補、duplicate=正式記憶との重複、confirm=既存内容の再確認として使ってください。add/correctionのtarget_record_idは、同じdomainの正式記録IDを明確に特定できる場合だけ設定してください。対象IDが不明なら無理にadd/correctionにせず、newまたはunknownにしてください。",
    "日常の小さな出来事も、後で会話のきっかけになる具体的な内容なら候補にしてください。重大な出来事だけに限定しないでください。ただし、その場限りの一時情報や単なる雑談は記憶にしないでください。",
    "出来事そのものと、お母さん自身の気持ち・感想・理由・評価は分けてください。本人が実際に話していない感情や理由を推測して作ってはいけません。出来事だけが語られた場合は出来事だけを候補にし、気持ちが語られていなければ感情の候補を作らないでください。",
    "チャッピーの質問や発言を、お母さん自身の経験・気持ちとして登録してはいけません。音声認識の誤りが疑われる語句も事実として登録しないでください。",
    "drawer_nameは既存の引き出し名を優先してください。同じ話題を指す既存名がある場合は、その名前を一字一句同じに使い、別表記を新しく作らないでください。ひらがな/カタカナ、全角/半角、空白、「〜について」の有無だけで別名にしないでください。ただし意味が似ているだけで別の話題は統合しないでください。新規の場合は内容に即した具体的な名前にし、仮名・説明文・空欄を出さないでください。適切に判断できない場合は候補を無理に作らないでください。",
    "unknownの候補は正式登録できない前提で、origin_labelは保存側で「出所不明」とします。duplicateとconfirmも自動で正式登録される候補ではありません。"
  ].join("\n");
  const userPrompt = [
    "【現在の固定ルール】", JSON.stringify(rulesResult.results || []),
    "【チャッピーの既存プロフィール】", JSON.stringify(profileResult.results || []),
    "【お母さんの正式な既存記憶】", JSON.stringify(memoriesResult.results || []),
    "【正式登録前の既存候補（全domain・新しい順に最大100件）】", JSON.stringify(candidatesResult.results || []),
    "既存候補と同じ内容を再度候補にしないでください。既存候補は未承認のまま保持し、AIの判断だけで変更・承認・削除してはいけません。",
    "【今回の会話】", body.conversation
  ].join("\n\n");

  let inference;
  try {
    inference = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      max_completion_tokens: 3072,
      temperature: 0.1,
      reasoning_effort: null,
      chat_template_kwargs: { enable_thinking: false, clear_thinking: true },
    });
  } catch (error) {
    return json({ error: "記憶候補の抽出に失敗しました", modelCalled: true, d1WritePerformed: false, detail: String(error?.message || error).slice(0, 300) }, 502, cors);
  }

  const raw = inference?.choices?.[0]?.message?.content ?? inference?.response;
  const resultText = typeof raw === "string" ? raw.trim()
    : Array.isArray(raw) ? raw.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text).join("").trim()
    : "";
  if (!resultText) return json({ error: "抽出結果が空でした", modelCalled: true, d1WritePerformed: false }, 502, cors);
  const parsed = parseModelJson(resultText);
  if (!parsed || !Array.isArray(parsed.items)) {
    return json({ error: "抽出結果をJSONとして読み取れませんでした", modelCalled: true, d1WritePerformed: false, responseLength: resultText.length }, 502, cors);
  }

  const domains = new Set(["mother", "chappy", "fixed_rule", "unknown"]);
  const types = new Set(["new", "add", "correction", "duplicate", "confirm", "import"]);
  let savedCandidates = 0;
  for (const item of parsed.items.slice(0, 30)) {
    if (!item || !domains.has(item.domain) || !types.has(item.item_type) ||
        !validText(item.content_original, 10000)) continue;
    const category = typeof item.category === "string" ? item.category.slice(0, 100) : "";
    const rawDrawer = typeof item.drawer_name === "string" ? item.drawer_name.slice(0, 200) : "";
    const existingDrawerRows = item.domain === "mother"
      ? memoriesResult.results || []
      : item.domain === "chappy" ? profileResult.results || [] : [];
    const drawer = item.domain === "mother" || item.domain === "chappy"
      ? resolveExistingDrawerName(rawDrawer, existingDrawerRows)
      : rawDrawer;
    const target = validText(item.target_record_id, 100) ? item.target_record_id : null;
    const reason = typeof item.reason === "string" ? item.reason.slice(0, 500) : "";
    const origin = item.domain === "unknown" ? "出所不明" : "会話から自動抽出";
    const fingerprint = await sha256(JSON.stringify([item.domain, item.item_type, category, drawer, item.content_original.trim(), target]));
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, target_record_id, reason, source_kind, source_reference, origin_label, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'conversation', '', ?, ?, 'new')",
    ).bind(crypto.randomUUID(), fingerprint, item.domain, item.item_type, category, drawer,
      item.content_original.trim(), target, reason, origin, new Date().toISOString()).run();
    savedCandidates += result.meta?.changes ?? 0;
  }
  return json({
    success: true,
    model: "@cf/zai-org/glm-4.7-flash",
    modelCalled: true,
    d1WritePerformed: true,
    savedCandidates,
    contextCounts: {
      fixedRules: rulesResult.results?.length || 0,
      chappyProfile: profileResult.results?.length || 0,
      memories: memoriesResult.results?.length || 0,
      pendingCandidates: candidatesResult.results?.length || 0,
    },
  }, 200, cors);
}

async function handlePendingMemoryItems(body, env, cors) {
  if (body.action === "list") {
    const domains = ["mother", "chappy", "fixed_rule", "unknown"];
    if (body.domain && !domains.includes(body.domain)) {
      return json({ error: "対象ドメインが正しくありません" }, 400, cors);
    }
    const result = body.domain
      ? await env.DB.prepare("SELECT id, domain, item_type, category, drawer_name, content_original, target_record_id, reason, source_kind, source_reference, origin_label, created_at, status FROM pending_memory_items WHERE status = 'new' AND domain = ? ORDER BY created_at ASC LIMIT 500").bind(body.domain).all()
      : await env.DB.prepare("SELECT id, domain, item_type, category, drawer_name, content_original, target_record_id, reason, source_kind, source_reference, origin_label, created_at, status FROM pending_memory_items WHERE status = 'new' ORDER BY created_at ASC LIMIT 500").all();
    return json({ success: true, items: result.results || [] }, 200, cors);
  }
  if (body.action === "create") {
    const allowedDomains = ["mother", "chappy", "fixed_rule"];
    const allowedTypes = ["new", "add", "correction", "duplicate", "confirm", "import"];
    if (!allowedDomains.includes(body.domain) || !allowedTypes.includes(body.item_type) ||
        !validText(body.content_original, 10000)) {
      return json({ error: "ドメイン・候補種別・原文を確認してください" }, 400, cors);
    }
    const category = typeof body.category === "string" ? body.category.slice(0, 100) : "";
    const drawer = typeof body.drawer_name === "string" ? body.drawer_name.slice(0, 200) : "";
    const target = validText(body.target_record_id, 100) ? body.target_record_id : null;
    const sourceKind = validText(body.source_kind, 50) ? body.source_kind : "unknown";
    const sourceReference = typeof body.source_reference === "string" ? body.source_reference.slice(0, 500) : "";
    const originLabel = validText(body.origin_label, 100) ? body.origin_label : "出所不明";
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : "";
    const original = body.content_original;
    let fingerprint;
    try {
      fingerprint = await sha256(JSON.stringify([
        body.domain, body.item_type, category, drawer, original, target
      ]));
    } catch (error) {
      console.error("Plan-B pending fingerprint error");
      return json({
        error: "候補の照合情報を作成できませんでした",
        ...(env.CHAPPY_LOCAL_ONLY === "true" ? { localDiagnostic: "pending-fingerprint: " + String(error?.message || error).slice(0, 300) } : {}),
      }, 500, cors);
    }
    try {
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO pending_memory_items (id, fingerprint, domain, item_type, category, drawer_name, content_original, target_record_id, reason, source_kind, source_reference, origin_label, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')",
    ).bind(crypto.randomUUID(), fingerprint, body.domain, body.item_type, category, drawer,
      original, target, reason, sourceKind, sourceReference, originLabel,
      new Date().toISOString()).run();

      return json({ success: true, saved: (result.meta?.changes ?? 0) > 0 }, 200, cors);
    } catch (error) {
      console.error("Plan-B pending insert error");
      return json({
        error: "候補を保存できませんでした",
        ...(env.CHAPPY_LOCAL_ONLY === "true" ? { localDiagnostic: "pending-insert: " + String(error?.message || error).slice(0, 300) } : {}),
      }, 500, cors);
    }
  }

  if (body.action === "approve") {
    if (!validText(body.id, 100)) return json({ error: "対象IDが正しくありません" }, 400, cors);
    const item = await env.DB.prepare(
      "SELECT id, domain, item_type, category, drawer_name, content_original, target_record_id, source_kind, source_reference, origin_label, created_at, status FROM pending_memory_items WHERE id = ?",
    ).bind(body.id).first();
    if (!item) return json({ error: "対象が見つかりません" }, 404, cors);
    if (item.status !== "new") return json({ error: "この候補は既に処理されています" }, 409, cors);
    if (item.domain === "unknown") return json({ error: "出所不明の候補は自動登録できません。内容を確認してから別途整理してください" }, 409, cors);

    const roomKey = item.domain === "mother" ? "mother_memories"
      : item.domain === "chappy" ? "chappy_profile" : "fixed_rules";
    const room = ADMIN_ROOMS[roomKey];
    if (!validText(item.category, 100) || (room.drawer && !validText(item.drawer_name, 200))) {
      return json({ error: "大分類または引き出し名が未設定です" }, 400, cors);
    }

    const existingApproval = await env.DB.prepare(
      "SELECT record_id FROM pending_item_approvals WHERE pending_item_id = ?",
    ).bind(item.id).first();
    if (existingApproval) return json({ error: "この候補は既に正式登録されています", recordId: existingApproval.record_id }, 409, cors);

    const statements = [];
    let recordId = item.target_record_id;
    if (item.item_type === "new" || item.item_type === "import") {
      recordId = await nextRecordId(room, env);
      const timestamp = new Date().toISOString();
      const insert = room.drawer
        ? env.DB.prepare("INSERT INTO " + room.table + " (id, category, drawer_name, content, created_at, updated_at, status, pending_item_id) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pending_memory_items WHERE id = ? AND status = 'new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?)")
            .bind(recordId, item.category, item.drawer_name, item.content_original, timestamp, timestamp, ACTIVE_STATUS, item.id, item.id, item.id)
        : env.DB.prepare("INSERT INTO " + room.table + " (id, category, content, created_at, updated_at, status, pending_item_id) SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pending_memory_items WHERE id = ? AND status = 'new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?)")
            .bind(recordId, item.category, item.content_original, timestamp, timestamp, ACTIVE_STATUS, item.id, item.id, item.id);
      statements.push(insert);
    } else if (item.item_type === "add" || item.item_type === "correction") {
      if (!validText(item.target_record_id, 100)) return json({ error: "追加・訂正対象の記録IDがありません" }, 400, cors);
      const target = await env.DB.prepare("SELECT id FROM " + room.table + " WHERE id = ?").bind(item.target_record_id).first();
      if (!target) return json({ error: "同じ領域に対象記録が見つかりません" }, 404, cors);
      const sql = item.item_type === "add"
        ? "UPDATE " + room.table + " SET content = content || ? || ?, updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM pending_memory_items WHERE id = ? AND status = 'new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?)"
        : "UPDATE " + room.table + " SET content = ?, updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM pending_memory_items WHERE id = ? AND status = 'new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?)";
      const stmt = item.item_type === "add"
        ? env.DB.prepare(sql).bind("\\n", item.content_original, new Date().toISOString(), item.target_record_id, item.id, item.id)
        : env.DB.prepare(sql).bind(item.content_original, new Date().toISOString(), item.target_record_id, item.id, item.id);
      statements.push(stmt);
    } else {
      return json({ error: "この候補種別は正式登録の対象外です" }, 400, cors);
    }

    statements.push(env.DB.prepare(
      "INSERT INTO pending_item_approvals (pending_item_id, domain, record_id, action, applied_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pending_memory_items WHERE id = ? AND status = 'new') AND NOT EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?) AND EXISTS (SELECT 1 FROM " + room.table + " WHERE id = ?)",
    ).bind(item.id, item.domain, recordId, item.item_type, new Date().toISOString(), item.id, item.id, recordId));
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO record_sources (id, domain, record_id, source_kind, source_reference, origin_label, pending_item_id, created_at) SELECT ?, ?, ?, ?, ?, CASE WHEN origin_label = '会話から抽出' THEN '会話から自動抽出' ELSE origin_label END, id, ? FROM pending_memory_items WHERE id = ? AND status = 'new' AND EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ? AND record_id = ?)",
    ).bind("approval:" + item.id, item.domain, recordId, item.source_kind || "unknown",
      item.source_reference || "", item.created_at || new Date().toISOString(), item.id, item.id, recordId));
    statements.push(env.DB.prepare(
      "UPDATE pending_memory_items SET status = 'registered' WHERE id = ? AND status = 'new' AND EXISTS (SELECT 1 FROM pending_item_approvals WHERE pending_item_id = ?) AND EXISTS (SELECT 1 FROM record_sources WHERE pending_item_id = ?)",
    ).bind(item.id, item.id, item.id));

    const results = await env.DB.batch(statements);
    const last = results[results.length - 1]?.meta?.changes ?? 0;
    if (last !== 1) return json({ error: "承認処理が競合しました。候補一覧を更新してください" }, 409, cors);
    return json({ success: true, domain: item.domain, status: "registered", recordId }, 200, cors);
  }
  if (body.action === "status") {
    if (!validText(body.id, 100) || !["reviewed", "ignored"].includes(body.status)) {
      return json({ error: "対象IDまたは状態が正しくありません" }, 400, cors);
    }
    const result = await env.DB.prepare("UPDATE pending_memory_items SET status = ? WHERE id = ? AND status = 'new'")
      .bind(body.status, body.id).run();
    const changes = result.meta?.changes ?? 0;
    return changes
      ? json({ success: true }, 200, cors)
      : json({ error: "対象が見つからないか、既に確認済みです" }, 404, cors);
  }
  return json({ error: "不明な操作です" }, 400, cors);
}

const NOT_IMPLEMENTED = new Set([
  "/memory-extract-test",
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const isAdminRoute = path.startsWith("/admin/");
    const cors = corsHeaders(request, env);
    const origin = request.headers.get("Origin") || "";

    // CORS is a browser-origin boundary, not authentication; non-browser callers still need credentials.
    if (origin && !cors["Access-Control-Allow-Origin"]) {
      return json({ error: "接続元が許可されていません" }, 403, cors);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method === "GET" && path === "/health") {
      return json({ success: true, worker: "super-violet-planB", stage: "core-foundation" }, 200, cors);
    }
    if (request.method !== "POST") {
      return json({ error: "Method Not Allowed" }, 405, cors);
    }
    if (isAdminRoute && !cors["Access-Control-Allow-Origin"]) {
      return json({ error: "管理画面の接続元が許可されていません" }, 403, cors);
    }

    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      const status = error.message === "REQUEST_TOO_LARGE" ? 413 : 400;
      return json({
        error: error.message === "REQUEST_TOO_LARGE"
          ? "リクエストが大きすぎます" : "JSON形式を確認してください",
      }, status, cors);
    }

    try {
      if (!env.DB) return json({ error: "Plan-B D1が未設定です" }, 500, cors);

      if (path === "/health") {
        return json({ success: true, worker: "super-violet-planB", stage: "core-foundation" }, 200, cors);
      }

      // Local-only diagnostic: verify the D1 binding and admin_sessions query without credentials.
      if (path === "/__local-d1-probe" && env.CHAPPY_LOCAL_ONLY === "true") {
        const bindingInfo = {
          dbType: typeof env.DB,
          prepareType: typeof env.DB?.prepare,
        };
        const checks = {};
        async function check(name, operation) {
          try {
            checks[name] = await operation();
          } catch (error) {
            checks[name] = {
              error: String(error?.name || "Error") + ": " + String(error?.message || error).slice(0, 300),
            };
          }
        }
        await check("prepare", async () => {
          const statement = env.DB.prepare("SELECT 1 AS probe_value");
          return { statementType: typeof statement, firstType: typeof statement.first, allType: typeof statement.all, runType: typeof statement.run };
        });
        await check("first", async () => {
          const result = await env.DB.prepare("SELECT 1 AS probe_value").first();
          return { value: result?.probe_value ?? null };
        });
        await check("all", async () => {
          const result = await env.DB.prepare("SELECT 1 AS probe_value").all();
          return { success: result?.success, results: result?.results ?? null };
        });
        await check("run", async () => {
          const result = await env.DB.prepare("SELECT 1 AS probe_value").run();
          return { success: result?.success, results: result?.results ?? null };
        });
        await check("table-count-first", async () => {
          const result = await env.DB.prepare(
            "SELECT COUNT(*) AS session_count FROM admin_sessions",
          ).first();
          return { sessionCount: Number(result?.session_count || 0) };
        });
        const failed = Object.values(checks).some((value) => value && value.error);
        return json({
          success: !failed,
          ...bindingInfo,
          checks,
        }, failed ? 500 : 200, cors);
      }

      if (path === "/enroll") return await handleEnroll(body, request, env, cors);

      if (path === "/admin/login") return await adminLogin(body, request, env, cors);
      if (path.startsWith("/admin/")) {
        if (!await requireAdmin(request, env)) return json({ error: "管理者認証の有効期限が切れています" }, 401, cors);
        if (path === "/admin/logout") {
          const tokenHash = await sha256(bearerToken(request));
          const result = await env.DB.prepare("UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
            .bind(new Date().toISOString(), tokenHash).run();
          return (result.meta?.changes ?? 0) > 0
            ? json({ success: true }, 200, cors)
            : json({ error: "ログアウト処理を確認できませんでした" }, 409, cors);
        }
        if (path === "/admin/records") return await handleAdminRecords(body, env, cors);
        if (path === "/admin/memory-candidates") return await handleCandidates(body, env, cors, true);
        if (path === "/admin/pending-memory-items") return await handlePendingMemoryItems(body, env, cors);
      }

      if (NOT_IMPLEMENTED.has(path)) {
        return json({
          error: "この機能はまだ実装中です",
          route: path,
          implementationStatus: "NOT_IMPLEMENTED",
        }, 501, cors);
      }

      if (path === "/memory-extract" || path === "/memory-candidates" || path === "/speak" || path === "/" || path === "/chat" ||
          Object.prototype.hasOwnProperty.call(READ_ROUTES, path)) {
        if (!await requireDevice(request, env)) {
          return json({ error: "端末認証に失敗しました" }, 401, cors);
        }
        if (path === "/memory-candidates") return await handleCandidates(body, env, cors, false);
        if (path === "/memory-extract") return await handleMemoryExtract(body, env, cors);
        if (path === "/speak") return await handleSpeak(body, env, cors);
        if (path === "/" || path === "/chat") return await handleChat(body, env, cors);
        if (body.action !== "list") return json({ error: "不明な操作です" }, 400, cors);
        return await handleKnowledgeRead(path, env, cors);
      }

      return json({ error: "指定されたURLは存在しません" }, 404, cors);
    } catch (error) {
      // Never log request bodies, credentials, device tokens, or memory text.
      console.error("Plan-B Worker error", {
        name: error?.name || "Error",
      });
      return json({
        error: "Worker内部でエラーが発生しました",
        ...(env.CHAPPY_LOCAL_ONLY === "true"
          ? { localDiagnostic: String(error?.message || error).slice(0, 500) }
          : {}),
      }, 500, cors);
    }
  },
};
