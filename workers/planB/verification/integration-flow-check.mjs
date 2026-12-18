import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";

const config = "workers/planB/wrangler.integration.jsonc";
const persist = "workers/planB/.integration-state";
const database = "chappy-planb-integration-sandbox";
const base = ["--yes", "wrangler@4.173.1", "d1", "execute", database, "--local", "--config", config, "--persist-to", persist];
const run = (args, label) => {
  console.log(label);
  const result = spawnSync("npx", [...base, ...args], {
    stdio: "inherit", env: { ...process.env, NO_COLOR: "1" }, timeout: 60000
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(label + " failed: " + result.status);
};
const token = "synthetic-planb-integration-device";
const tokenHash = createHash("sha256").update(token).digest("hex");
const revokedToken = "synthetic-planb-revoked-device";
const revokedTokenHash = createHash("sha256").update(revokedToken).digest("hex");
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";

rmSync(persist, { recursive: true, force: true });
run(["--file", "workers/planB/schema.sql"], "Create isolated integration D1");
run(["--command", "INSERT INTO device_tokens (id, token_hash, created_at, revoked_at, label) VALUES ('synthetic-integration-device', " + quote(tokenHash) + ", " + quote(new Date().toISOString()) + ", NULL, '架空の接続確認端末'), ('synthetic-revoked-device', " + quote(revokedTokenHash) + ", " + quote(new Date().toISOString()) + ", " + quote(new Date().toISOString()) + ", '架空の失効済み端末');"], "Seed synthetic active and revoked device tokens");

const origin = "http://127.0.0.1:8788";
const server = spawn("npx", [
  "--yes", "wrangler@4.173.1", "dev", "--local", "--config", config,
  "--ip", "127.0.0.1", "--port", "8788", "--persist-to", persist
], {
  detached: process.platform !== "win32",
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NO_COLOR: "1" }
});
let logs = "";
server.stdout.on("data", chunk => { logs += chunk.toString(); });
server.stderr.on("data", chunk => { logs += chunk.toString(); });

async function waitForWorker() {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("Local integration Worker exited early:\n" + logs);
    try {
      const response = await fetch(origin + "/health", { signal: AbortSignal.timeout(3000) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("Local integration Worker did not start:\n" + logs);
}
async function postWithToken(path, body, authToken) {
  const response = await fetch(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": origin,
      "Authorization": "Bearer " + authToken
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  return { status: response.status, response };
}
async function post(path, body) { return postWithToken(path, body, token); }
try {
  await waitForWorker();

  const preflight = await fetch(origin + "/speak", {
    method: "OPTIONS",
    headers: {
      "Origin": origin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type"
    }
  });
  if (preflight.status !== 204 ||
      preflight.headers.get("Access-Control-Allow-Origin") !== origin ||
      !(preflight.headers.get("Access-Control-Allow-Headers") || "").toLowerCase().includes("authorization")) {
    throw new Error("Allowed-origin CORS preflight failed: " + JSON.stringify({
      status: preflight.status,
      allowOrigin: preflight.headers.get("Access-Control-Allow-Origin"),
      allowHeaders: preflight.headers.get("Access-Control-Allow-Headers")
    }));
  }
  console.log("PASS: allowed-origin browser preflight permits Authorization and JSON.");

  const deniedOrigin = await fetch(origin + "/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Origin": "https://not-allowed.example" },
    body: JSON.stringify({ stream: true, contents: [] })
  });
  if (deniedOrigin.status !== 403 || deniedOrigin.headers.get("Access-Control-Allow-Origin")) {
    throw new Error("Unapproved browser origin was not rejected.");
  }
  console.log("PASS: unapproved browser origin is rejected.");

  const noToken = await fetch(origin + "/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Origin": origin },
    body: JSON.stringify({ text: "unauthenticated synthetic request" })
  });
  if (noToken.status !== 401) {
    throw new Error("Device-authenticated voice route accepted a request without a token.");
  }
  console.log("PASS: voice route rejects requests without a device token.");

  const invalidToken = await postWithToken("/chat", { stream: true, contents: [] }, "synthetic-unknown-device-token");
  if (invalidToken.status !== 401) {
    throw new Error("Device-authenticated route accepted an unknown token.");
  }
  console.log("PASS: device-authenticated route rejects an unknown token.");

  const revoked = await postWithToken("/speak", { text: "revoked synthetic request" }, revokedToken);
  if (revoked.status !== 401) {
    throw new Error("Device-authenticated voice route accepted a revoked token.");
  }
  console.log("PASS: voice route rejects a revoked device token.");

  const chat = await post("/chat", {
    stream: true,
    contents: [{ role: "user", parts: [{ text: "架空の会話：青い花を見た" }] }]
  });
  if (chat.status !== 200) throw new Error("Chat route failed: HTTP " + chat.status);
  const chatText = await chat.response.text();
  if (!chatText.includes("これは架空の接続確認だよ") || !chatText.includes("[DONE]")) {
    throw new Error("Chat stream did not reach the frontend-compatible SSE response.");
  }
  console.log("PASS: frontend-shaped chat request receives synthetic SSE reply.");
  const speech = await post("/speak", { text: "これは架空の音声確認だよ" });
  const speechBytes = new Uint8Array(await speech.response.arrayBuffer());
  const speechType = (speech.response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (speech.status !== 200 || speechType !== "audio/mpeg" ||
      speechBytes.length < 4 || speechBytes[0] !== 73 || speechBytes[1] !== 68 || speechBytes[2] !== 51) {
    throw new Error("Voice route did not return synthetic MP3 bytes: " + JSON.stringify({
      status: speech.status, contentType: speechType, byteLength: speechBytes.length
    }));
  }
  if (speech.response.headers.get("Cache-Control") !== "no-store") {
    throw new Error("Voice response is missing no-store cache protection.");
  }
  console.log("PASS: authenticated speak request returns synthetic MP3 bytes with no-store headers.");


  const conversation = "お母さん：架空の会話：青い花を見た";
  const extracted = await post("/memory-extract", { conversation });
  const extractedData = await extracted.response.json();
  if (extracted.status !== 200 || extractedData.success !== true ||
      extractedData.modelCalled !== true || extractedData.d1WritePerformed !== true ||
      extractedData.savedCandidates !== 1) {
    throw new Error("Memory extraction/save failed: " + JSON.stringify({ status: extracted.status, data: extractedData }));
  }
  console.log("PASS: conversation reaches extraction and one pending candidate is saved.");

  const listed = await post("/memory-candidates", { action: "list" });
  const listedData = await listed.response.json();
  if (listed.status !== 200 || !listedData.candidates?.some(item =>
    item.content === "架空の会話から抽出された花の記憶"
  )) {
    throw new Error("Saved candidate was not returned to the mother-facing candidate refresh.");
  }
  console.log("PASS: saved candidate is returned by the frontend refresh route.");

  const repeated = await post("/memory-extract", { conversation });
  const repeatedData = await repeated.response.json();
  if (repeated.status !== 200 || repeatedData.savedCandidates !== 0) {
    throw new Error("Repeated extraction was not deduplicated: " + JSON.stringify(repeatedData));
  }
  console.log("PASS: repeated extraction does not create a duplicate candidate.");
  console.log("PASS: complete local conversation → reply → extraction → D1 candidate → refresh flow.");
} finally {
  if (server.exitCode === null) {
    try {
      if (process.platform !== "win32" && server.pid) process.kill(-server.pid, "SIGTERM");
      else server.kill("SIGTERM");
    } catch {}
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 3000);
      server.once("exit", () => { clearTimeout(timeout); resolve(); });
    });
    try {
      if (process.platform !== "win32" && server.pid) process.kill(-server.pid, "SIGKILL");
    } catch {}
  }
}
