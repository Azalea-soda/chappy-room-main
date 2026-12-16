import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";

const config = "workers/planB/wrangler.jsonc";
const persist = "workers/planB/.local-state";
const database = "chappy-planb-sandbox";
const base = ["--yes", "wrangler@4.173.1", "d1", "execute", database, "--local", "--config", config, "--persist-to", persist];

function runWrangler(args, label) {
  console.log(label);
  const result = spawnSync("npx", [...base, ...args], {
    stdio: "inherit",
    env: { ...process.env, NO_COLOR: "1" },
    timeout: 45000
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status}`);
}

const hash = value => createHash("sha256").update(value).digest("hex");
const sqlString = value => "'" + String(value).replaceAll("'", "''") + "'";
const adminToken = "planb-synthetic-admin-token-only";
const deviceToken = "planb-synthetic-device-token-only";
const now = new Date().toISOString();
const expiry = "2099-01-01T00:00:00.000Z";

// CI always recreates this ignored, disposable local-only state.
rmSync(persist, { recursive: true, force: true });
runWrangler(["--file", "workers/planB/schema.sql"], "Initialize isolated local D1 from Plan-B schema");

const seed = [
  "INSERT OR REPLACE INTO admin_sessions (id, token_hash, created_at, expires_at, revoked_at) VALUES ('synthetic-admin-session', " + sqlString(hash(adminToken)) + ", " + sqlString(now) + ", " + sqlString(expiry) + ", NULL);",
  "INSERT OR REPLACE INTO device_tokens (id, token_hash, created_at, revoked_at, label) VALUES ('synthetic-device', " + sqlString(hash(deviceToken)) + ", " + sqlString(now) + ", NULL, '架空テスト端末');"
].join("\n");
runWrangler(["--command", seed], "Seed only synthetic admin/device credentials");

// First isolate the D1 binding in a minimal Worker, separate from the Chappy application routes.
const isolated = spawnSync("node", ["workers/planB/tests/d1-binding-isolation-check.mjs"], {
  stdio: "inherit",
  timeout: 90000
});
if (isolated.error) throw isolated.error;
if (isolated.status !== 0) throw new Error("Minimal Worker D1 isolation check failed or exceeded 90 seconds.");

let server;
let output = "";
try {
  server = spawn("npx", [
    "--yes", "wrangler@4.173.1", "dev", "--local",
    "--config", config, "--ip", "127.0.0.1", "--port", "8787",
    "--persist-to", persist
  ], {
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NO_COLOR: "1" }
  });
  server.stdout.on("data", chunk => { output += chunk.toString(); });
  server.stderr.on("data", chunk => { output += chunk.toString(); });

  const origin = "http://127.0.0.1:8787";
  async function waitForServer() {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error("Wrangler exited early:\n" + output);
      try {
        const response = await fetch(origin + "/health", { signal: AbortSignal.timeout(5000) });
        if (response.ok) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("Wrangler did not become ready within 60 seconds:\n" + output);
  }

  async function post(path, body, token = adminToken) {
    const response = await fetch(origin + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Origin": origin,
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
    return { status: response.status, data: await response.json() };
  }

  async function createPending(domain, itemType, content, targetRecordId = null) {
    const created = await post("/admin/pending-memory-items", {
      action: "create", domain, item_type: itemType,
      category: "検証用",
      drawer_name: domain === "fixed_rule" ? "" : "架空テスト",
      content_original: content, target_record_id: targetRecordId,
      source_kind: "synthetic-test", source_reference: "ci-only",
      origin_label: "架空テストデータ", reason: "CI動作確認"
    });
    if (created.status !== 200 || created.data.saved !== true) {
      throw new Error("Candidate create failed: " + JSON.stringify(created) + "\nWorker log:\n" + output);
    }
    const listed = await post("/admin/pending-memory-items", { action: "list", domain });
    const item = listed.data.items?.find(row => row.content_original === content);
    if (listed.status !== 200 || !item) throw new Error("Candidate not listed: " + content);
    return item.id;
  }

  await waitForServer();

  // First verify the local D1 binding independently of admin authentication.
  const d1Probe = await post("/__local-d1-probe", {});
  if (d1Probe.status !== 200 || d1Probe.data.success !== true || d1Probe.data.checks?.["table-count-first"]?.sessionCount !== 1) {
    throw new Error("Local D1 binding probe failed: " + JSON.stringify(d1Probe) + "\nWorker log:\n" + output);
  }
  console.log("PASS: local D1 binding can query admin_sessions.");

  // Isolate admin authentication and the pending-list D1 read before testing writes.
  const adminListProbe = await post("/admin/pending-memory-items", { action: "list", domain: "mother" });
  if (adminListProbe.status !== 200 || !Array.isArray(adminListProbe.data.items)) {
    throw new Error("Admin auth/list probe failed before candidate creation: " + JSON.stringify(adminListProbe) + "\nWorker log:\n" + output);
  }
  console.log("PASS: synthetic admin authentication and pending-list D1 read.");

  const motherId = await createPending("mother", "new", "架空のお母さん記憶：青い花を見た");
  const motherApproval = await post("/admin/pending-memory-items", { action: "approve", id: motherId });
  if (motherApproval.status !== 200 || motherApproval.data.domain !== "mother") throw new Error("Mother approval failed");
  const duplicate = await post("/admin/pending-memory-items", { action: "approve", id: motherId });
  if (duplicate.status !== 409) throw new Error("Duplicate approval was not rejected");
  const memories = await post("/memories", { action: "list" }, deviceToken);
  if (memories.status !== 200 || !memories.data.memories?.some(row => row.id === motherApproval.data.recordId)) {
    throw new Error("Approved mother memory was not readable");
  }

  const chappyId = await createPending("chappy", "new", "架空プロフィール：星が好き");
  const chappyApproval = await post("/admin/pending-memory-items", { action: "approve", id: chappyId });
  if (chappyApproval.status !== 200 || chappyApproval.data.domain !== "chappy") throw new Error("Chappy approval failed");
  const profile = await post("/chappy-profile", { action: "list" }, deviceToken);
  if (profile.status !== 200 || !profile.data.profile?.some(row => row.id === chappyApproval.data.recordId)) {
    throw new Error("Approved Chappy profile was not readable");
  }

  const fixedId = await createPending("fixed_rule", "new", "架空ルール：個人情報を使わない");
  const fixedApproval = await post("/admin/pending-memory-items", { action: "approve", id: fixedId });
  if (fixedApproval.status !== 200 || fixedApproval.data.domain !== "fixed_rule") throw new Error("Fixed-rule approval failed");
  const rules = await post("/fixed-rules", { action: "list" }, deviceToken);
  if (rules.status !== 200 || !rules.data.fixedRules?.some(row => row.id === fixedApproval.data.recordId)) {
    throw new Error("Approved fixed rule was not readable");
  }

  const unknownId = await createPending("unknown", "new", "架空の出所不明候補");
  const unknown = await post("/admin/pending-memory-items", { action: "approve", id: unknownId });
  if (unknown.status !== 409) throw new Error("Unknown-origin candidate was not blocked");

  const crossId = await createPending("chappy", "add", "別領域への追加を試みる架空データ", motherApproval.data.recordId);
  const cross = await post("/admin/pending-memory-items", { action: "approve", id: crossId });
  if (cross.status !== 404) throw new Error("Cross-domain target was not rejected");

  console.log("PASS: actual Worker + local D1 CRUD, pending list, domain-specific approval, device reads, duplicate protection, unknown-origin block, cross-domain isolation.");
} finally {
  if (server) {
    const signalGroup = signal => {
      try {
        if (process.platform !== "win32" && server.pid) process.kill(-server.pid, signal);
        else if (server.exitCode === null) server.kill(signal);
      } catch {}
    };
    if (server.exitCode === null) {
      signalGroup("SIGTERM");
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 3000);
        server.once("exit", () => { clearTimeout(timeout); resolve(); });
      });
    }
    // Stop Wrangler's descendants before the next test or CI cleanup.
    if (process.platform !== "win32" && server.pid) signalGroup("SIGKILL");
  }
}
