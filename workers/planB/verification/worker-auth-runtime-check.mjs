import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.js";

const ALLOWED_ORIGIN = "https://azalea-soda.github.io";
const DISALLOWED_ORIGIN = "https://not-allowed.example";
const now = new Date().toISOString();

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function makeDb({ deviceTokens = [], adminSessions = [] } = {}) {
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) {
          values = args;
          return statement;
        },
        async first() {
          if (sql.includes("FROM device_tokens")) {
            const [tokenHash] = values;
            return deviceTokens.find((row) =>
              row.token_hash === tokenHash && row.revoked_at === null
            ) ? { id: "synthetic-device" } : null;
          }
          if (sql.includes("FROM admin_sessions")) {
            const [tokenHash, timestamp] = values;
            return adminSessions.find((row) =>
              row.token_hash === tokenHash &&
              row.revoked_at === null &&
              row.expires_at > timestamp
            ) ? { id: "synthetic-admin-session" } : null;
          }
          throw new Error("Unexpected first() SQL in isolated auth check");
        },
        async all() {
          // Empty synthetic result sets are sufficient to exercise authenticated routing.
          return { results: [] };
        },
        async run() {
          throw new Error("Unexpected write attempted in isolated auth check");
        },
      };
      return statement;
    },
  };
}

async function call(path, {
  method = "POST",
  origin = ALLOWED_ORIGIN,
  token = "",
  body = { action: "list" },
  db = makeDb(),
  localOnly = false,
  ai = undefined,
} = {}) {
  const headers = {};
  if (origin !== null) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method !== "GET" && method !== "OPTIONS") {
    headers["Content-Type"] = "application/json";
  }
  const request = new Request(`https://planb-isolated.invalid${path}`, {
    method,
    headers,
    ...(method !== "GET" && method !== "OPTIONS"
      ? { body: JSON.stringify(body) }
      : {}),
  });
  return worker.fetch(request, {
    DB: db,
    ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    ...(localOnly ? { CHAPPY_LOCAL_ONLY: "true" } : {}),
    ...(ai ? { AI: ai } : {}),
  });
}

const deviceToken = "synthetic-device-token-never-used-outside-this-check";
const adminToken = "synthetic-admin-token-never-used-outside-this-check";
const activeDb = makeDb({
  deviceTokens: [{ token_hash: hash(deviceToken), revoked_at: null }],
  adminSessions: [{
    token_hash: hash(adminToken),
    revoked_at: null,
    expires_at: "2999-01-01T00:00:00.000Z",
  }],
});
const revokedDeviceDb = makeDb({
  deviceTokens: [{ token_hash: hash(deviceToken), revoked_at: now }],
});
const revokedAdminDb = makeDb({
  adminSessions: [{
    token_hash: hash(adminToken),
    revoked_at: now,
    expires_at: "2999-01-01T00:00:00.000Z",
  }],
});
const expiredAdminDb = makeDb({
  adminSessions: [{
    token_hash: hash(adminToken),
    revoked_at: null,
    expires_at: "2000-01-01T00:00:00.000Z",
  }],
});

// Public health endpoint.
assert.equal((await call("/health", { method: "GET" })).status, 200);

// Browser-origin boundary and preflight.
assert.equal((await call("/fixed-rules", { origin: DISALLOWED_ORIGIN })).status, 403);
assert.equal((await call("/fixed-rules", {
  method: "OPTIONS", origin: ALLOWED_ORIGIN,
})).status, 204);
assert.equal((await call("/fixed-rules", {
  method: "OPTIONS", origin: DISALLOWED_ORIGIN,
})).status, 403);

// Device routes reject missing, invalid, revoked, and no-Origin credentials.
assert.equal((await call("/fixed-rules")).status, 401);
assert.equal((await call("/fixed-rules", { origin: null, token: "" })).status, 401);
assert.equal((await call("/fixed-rules", {
  token: "invalid-synthetic-token",
})).status, 401);
assert.equal((await call("/fixed-rules", {
  token: deviceToken, db: revokedDeviceDb,
})).status, 401);
assert.equal((await call("/fixed-rules", {
  token: deviceToken, db: activeDb,
})).status, 200);

// Admin routes reject missing, invalid, expired, and revoked sessions.
const adminBody = { room: "mother_memories", action: "list" };
assert.equal((await call("/admin/records", { body: adminBody })).status, 401);
assert.equal((await call("/admin/records", {
  body: adminBody, token: "invalid-synthetic-admin",
})).status, 401);
assert.equal((await call("/admin/records", {
  body: adminBody, token: adminToken, db: expiredAdminDb,
})).status, 401);
assert.equal((await call("/admin/records", {
  body: adminBody, token: adminToken, db: revokedAdminDb,
})).status, 401);
assert.equal((await call("/admin/records", {
  body: adminBody, token: adminToken, db: activeDb,
})).status, 200);



{
  const visibleCandidates = [
    { id: "P-M-001", domain: "mother", type: "new", category: "好きなもの", drawer_name: "花", content: "架空の母親候補", source_kind: "conversation", origin_label: "会話から自動抽出" },
    { id: "P-C-001", domain: "chappy", type: "correction", category: "話し方", drawer_name: "口調", content: "架空のチャッピー候補", source_kind: "conversation", origin_label: "会話から自動抽出" },
  ];
  const candidateDb = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          if (sql.includes("FROM device_tokens")) {
            const [tokenHash] = values;
            return tokenHash === hash(deviceToken) ? { id: "synthetic-device" } : null;
          }
          throw new Error("Unexpected first() SQL in pending-candidate check");
        },
        async all() {
          assert.match(sql, /FROM pending_memory_items/);
          assert.match(sql, /status = 'new'/);
          assert.match(sql, /domain IN \\(\s*'mother',\s*'chappy'\\s*\\)/);
          assert.match(sql, /source_kind/);
          assert.match(sql, /origin_label/);
          return { results: visibleCandidates };
        },
        async run() {
          throw new Error("Device candidate-list route must never write to D1");
        },
      };
      return statement;
    },
  };
  assert.equal((await call("/memory-candidates", { db: candidateDb })).status, 401);
  const response = await call("/memory-candidates", {
    token: deviceToken, db: candidateDb, body: { action: "list" },
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.candidates.map(item => item.domain), ["mother", "chappy"]);
  assert.equal(data.candidates[0].origin_label, "会話から自動抽出");
  assert.equal(data.candidates[1].source_kind, "conversation");
  const mutation = await call("/memory-candidates", {
    token: deviceToken, db: candidateDb, body: { action: "status", id: "P-M-001", status: "registered" },
  });
  assert.equal(mutation.status, 400);
  console.log("PASS: tentative M/C candidates require device auth, expose provenance, remain read-only, and exclude fixed_rule/unknown domains.");
}

console.log("PASS: actual Plan-B Worker fetch handler enforces synthetic device/admin auth, revocation/expiry, CORS, preflight, and public health behavior.");

// Voice synthesis privacy contract: verify the real /speak route sends text in
// an HTTPS form-encoded POST body, never in the URL, and proxies audio bytes.
{
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    requests.push({ url, method: init.method || "GET", headers: init.headers, body: init.body });
    if (url === "https://api.tts.quest/v3/voicevox/synthesis") {
      return new Response(JSON.stringify({
        success: true,
        speakerName: "ずんだもん ノーマル",
        mp3StreamingUrl: "https://audio.tts.quest/synthetic-audio.mp3",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url === "https://audio.tts.quest/synthetic-audio.mp3") {
      return new Response(new Uint8Array([0x49, 0x44, 0x33]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    }
    throw new Error("Unexpected URL in synthetic voice test");
  };
  try {
    const privateTestText = "架空のプライバシー検査用テキスト";
    const response = await call("/speak", {
      token: deviceToken,
      db: activeDb,
      body: { text: privateTestText },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
    assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [0x49, 0x44, 0x33]);
    assert.equal(requests.length, 2);
    const synthesisRequest = requests[0];
    assert.equal(synthesisRequest.url, "https://api.tts.quest/v3/voicevox/synthesis");
    assert.equal(synthesisRequest.method, "POST");
    assert.match(new Headers(synthesisRequest.headers).get("Content-Type"), /application\/x-www-form-urlencoded/i);
    assert.equal(new URLSearchParams(synthesisRequest.body).get("speaker"), "3");
    assert.equal(new URLSearchParams(synthesisRequest.body).get("text"), privateTestText);
    assert.equal(synthesisRequest.url.includes(privateTestText), false);
    assert.equal(requests[1].url, "https://audio.tts.quest/synthetic-audio.mp3");
    assert.equal(requests[1].method, "GET");
  } finally {
    globalThis.fetch = originalFetch;
  }
}
console.log("PASS: /speak sends synthetic text only in an HTTPS form-urlencoded POST body and proxies audio without exposing the source URL.");

// Local-only provider shutdown: exercise the real Worker fetch handler with
// synthetic credentials and prove that no external fetch or Workers AI call occurs.
const originalFetch = globalThis.fetch;
let externalFetchCalls = 0;
let aiCalls = 0;
globalThis.fetch = async (...args) => {
  externalFetchCalls += 1;
  throw new Error("External network access must not occur in local-only mode");
};
const aiStub = {
  async run() {
    aiCalls += 1;
    throw new Error("Workers AI must not run in local-only mode");
  },
};
try {
  const localOnlyOptions = {
    token: deviceToken,
    db: activeDb,
    localOnly: true,
    ai: aiStub,
  };
  const chatResponse = await call("/chat", {
    ...localOnlyOptions,
    body: { contents: [{ role: "user", parts: [{ text: "架空のテスト会話" }] }] },
  });
  assert.equal(chatResponse.status, 503);
  assert.match((await chatResponse.json()).error, /外部チャット通信は停止/);

  const speakResponse = await call("/speak", {
    ...localOnlyOptions,
    body: { text: "架空の読み上げテキスト" },
  });
  assert.equal(speakResponse.status, 503);
  assert.match((await speakResponse.json()).error, /音声合成への外部通信は停止/);

  const extractResponse = await call("/memory-extract", {
    ...localOnlyOptions,
    body: { conversation: "架空の記憶抽出テスト会話" },
  });
  assert.equal(extractResponse.status, 503);
  const extractResult = await extractResponse.json();
  assert.equal(extractResult.modelCalled, false);
  assert.equal(extractResult.d1WritePerformed, false);
  assert.match(extractResult.error, /記憶抽出AIへの外部通信は停止/);

  assert.equal(externalFetchCalls, 0, "No external HTTP fetch is allowed in local-only mode");
  assert.equal(aiCalls, 0, "Workers AI must not be called in local-only mode");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("PASS: local-only mode blocks chat, speech synthesis, and memory extraction before any external HTTP or Workers AI call.");



// Automatic memory extraction integration: use a synthetic Workers AI response
// and an in-memory D1 contract. No external network, real user data, or paid API.
{
  const stored = new Map();
  const writes = [];
  const contextRows = {
    fixed_rules: [{ id: "FR001", category: "会話", content: "自然に話す" }],
    chappy_profile: [{ id: "C001", category: "性格", drawer_name: "話し方", content: "やさしい" }],
    mother_memories: [{ id: "M001", category: "好きなもの", drawer_name: "たけのこ", content: "たけのこが好き" }],
    pending_memory_items: [{
      id: "P001", domain: "mother", item_type: "new",
      category: "好きなもの", drawer_name: "花", content_original: "チューリップも好き",
      target_record_id: null, reason: "", origin_label: "会話から抽出"
    }],
  };
  const extractionDb = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          if (sql.includes("FROM device_tokens")) {
            const [tokenHash] = values;
            return tokenHash === hash(deviceToken) ? { id: "synthetic-device" } : null;
          }
          throw new Error("Unexpected first() SQL in extraction integration test: " + sql);
        },
        async all() {
          if (sql.includes("FROM fixed_rules")) return { results: contextRows.fixed_rules };
          if (sql.includes("FROM chappy_profile")) return { results: contextRows.chappy_profile };
          if (sql.includes("FROM mother_memories")) return { results: contextRows.mother_memories };
          if (sql.includes("FROM pending_memory_items")) return { results: contextRows.pending_memory_items };
          throw new Error("Unexpected extraction context query: " + sql);
        },
        async run() {
          if (!sql.includes("INSERT OR IGNORE INTO pending_memory_items")) {
            throw new Error("Unexpected extraction write query: " + sql);
          }
          const [id, fingerprint, domain, itemType, category, drawer, content, target, reason, origin, createdAt] = values;
          if (stored.has(fingerprint)) return { meta: { changes: 0 } };
          stored.set(fingerprint, { id, fingerprint, domain, itemType, category, drawer, content, target, reason, origin, createdAt, status: "new" });
          writes.push({ domain, itemType, drawer, content });
          return { meta: { changes: 1 } };
        },
      };
      return statement;
    },
  };
  const modelCandidate = {
    domain: "mother",
    item_type: "new",
    category: "好きなもの",
    drawer_name: "タケノコ",
    content_original: "お母さんはたけのこを食べた",
    target_record_id: null,
    reason: "本人が話した日常の出来事",
  };
  const ai = {
    async run(model, input) {
      assert.equal(model, "@cf/zai-org/glm-4.7-flash");
      const prompt = input.messages.map(item => item.content).join("\\n");
      assert.match(prompt, /たけのこが好き/);
      assert.match(prompt, /庭で育てたチューリップが咲いた/);
      assert.match(prompt, /正式登録前の既存候補/);
      return { response: JSON.stringify({ items: [modelCandidate] }) };
    },
  };
  const options = {
    token: deviceToken,
    db: extractionDb,
    ai,
    body: { conversation: "お母さん: 庭で育てたチューリップが咲いたよ。" },
  };
  const first = await call("/memory-extract", options);
  assert.equal(first.status, 200);
  const firstData = await first.json();
  assert.equal(firstData.success, true);
  assert.equal(firstData.modelCalled, true);
  assert.equal(firstData.d1WritePerformed, true);
  assert.equal(firstData.savedCandidates, 1);
  assert.deepEqual(firstData.contextCounts, {
    fixedRules: 1, chappyProfile: 1, memories: 1, pendingCandidates: 1,
  });
  assert.equal(stored.size, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].content, modelCandidate.content_original);
  assert.equal(writes[0].drawer, "たけのこ", "AI kana variant must be saved with the existing canonical drawer label");
  assert.equal(contextRows.mother_memories[0].drawer_name, "たけのこ", "Existing confirmed memory must remain unchanged");

  // The exact same model result is safely suppressed by the D1 fingerprint.
  const second = await call("/memory-extract", options);
  assert.equal(second.status, 200);
  const secondData = await second.json();
  assert.equal(secondData.savedCandidates, 0);
  assert.equal(stored.size, 1);
  assert.equal(writes.length, 1);
}
console.log("PASS: authenticated /memory-extract uses synthetic AI output, includes existing knowledge/pending context, stores a pending candidate, and suppresses exact duplicates without external network calls.");
