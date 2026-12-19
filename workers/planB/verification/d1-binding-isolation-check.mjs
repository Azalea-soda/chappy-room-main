import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const persist = resolve("workers/planB/.local-state");
const configPath = resolve(persist, "d1-probe-wrangler.jsonc");
const workerPath = resolve(persist, "d1-probe-worker.mjs");
const port = "8788";

// Reuse the exact D1 binding configured by the main Plan-B Wrangler config.
// This keeps the isolated probe on the same disposable local D1 state as the
// initializer, instead of silently creating a separate database with a dummy ID.
const mainConfig = JSON.parse(readFileSync(resolve("workers/planB/wrangler.jsonc"), "utf8"));
const mainD1 = mainConfig.d1_databases?.find(database => database.binding === "DB");
if (!mainD1?.database_name || !mainD1?.database_id) {
  throw new Error("Plan-B Wrangler config is missing the DB D1 binding.");
}
if (mainD1.database_name !== "chappy-planb-sandbox") {
  throw new Error("Unexpected Plan-B D1 database name: " + mainD1.database_name);
}
const origin = `http://127.0.0.1:${port}`;

mkdirSync(persist, { recursive: true });
writeFileSync(workerPath, `export default {
  async fetch(request, env) {
    try {
      const one = await env.DB.prepare("SELECT 1 AS value").first();
      const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM admin_sessions").first();
      return Response.json({ success: one?.value === 1 && count?.count === 1, one, count });
    } catch (error) {
      return Response.json({ success: false, error: String(error) }, { status: 500 });
    }
  }
};\n`);
writeFileSync(configPath, JSON.stringify({
  name: "planb-d1-binding-isolation",
  main: "d1-probe-worker.mjs",
  compatibility_date: "2026-12-08",
  workers_dev: false,
  d1_databases: [{
    binding: "DB",
    database_name: mainD1.database_name,
    database_id: mainD1.database_id
  }]
}, null, 2));

let output = "";
const server = spawn("npx", [
  "--yes", "wrangler@4.173.1", "dev", "--local",
  "--config", configPath, "--ip", "127.0.0.1", "--port", port,
  "--persist-to", persist
], {
  detached: process.platform !== "win32",
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NO_COLOR: "1" }
});
server.stdout.on("data", chunk => { output += chunk.toString(); });
server.stderr.on("data", chunk => { output += chunk.toString(); });

try {
  const deadline = Date.now() + 45000;
  let response;
  let data;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("Isolated Worker exited early: " + output);
    try {
      const signal = AbortSignal.timeout(10000);
      response = await fetch(origin, { method: "POST", signal });
      data = await response.json();
      break;
    } catch (error) {
      if (error?.name === "TimeoutError") throw new Error("D1 probe request timed out after 10 seconds: " + output);
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
  if (!response) throw new Error("Isolated Worker did not start within 45 seconds: " + output);
  if (!response.ok || data.success !== true) {
    throw new Error("Minimal Worker D1 query failed: " + JSON.stringify({ status: response.status, data }) + "\nWorker log:\n" + output);
  }
  console.log("PASS: minimal standalone Worker can query the same local D1 binding: " + JSON.stringify(data));
} finally {
  // npx may leave Wrangler/workerd descendants alive when only the npx parent is killed.
  // On POSIX runners, stop the entire detached process group so the probe exits reliably.
  const signalGroup = signal => {
    try {
      if (process.platform !== "win32" && server.pid) process.kill(-server.pid, signal);
      else if (server.exitCode === null) server.kill(signal);
    } catch {}
  };
  if (server.exitCode === null) {
    signalGroup("SIGTERM");
    await new Promise(resolve => {
      const timer = setTimeout(resolve, 3000);
      server.once("exit", () => { clearTimeout(timer); resolve(); });
    });
  }
  // Also remove any descendants that did not exit with the npx launcher.
  if (process.platform !== "win32" && server.pid) signalGroup("SIGKILL");
}
