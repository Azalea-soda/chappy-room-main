import { spawn } from "node:child_process";

const url = "http://127.0.0.1:8787/";
const args = [
  "--yes",
  "wrangler@4.173.1",
  "dev",
  "--local",
  "--config",
  "workers/planB/wrangler.jsonc",
  "--ip",
  "127.0.0.1",
  "--port",
  "8787",
  "--persist-to",
  "workers/planB/.local-state"
];

const child = spawn("npx", args, {
  detached: process.platform !== "win32",
  stdio: "inherit",
  env: { ...process.env, NO_COLOR: "1" }
});

let ready = false;
let childExit = null;
child.on("exit", (code, signal) => {
  childExit = { code, signal };
});

try {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (childExit) {
      throw new Error(`Wrangler exited before becoming ready: ${JSON.stringify(childExit)}`);
    }

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      console.log(`Local Worker responded at ${url} with HTTP ${response.status}.`);
      ready = true;
      break;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  if (!ready) {
    throw new Error("Local Worker did not become ready within 60 seconds.");
  }
} finally {
  const signalGroup = signal => {
    try {
      if (process.platform !== "win32" && child.pid) process.kill(-child.pid, signal);
      else if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    } catch {}
  };
  if (child.exitCode === null && child.signalCode === null) {
    signalGroup("SIGTERM");
    await new Promise(resolve => {
      const timer = setTimeout(resolve, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  // Wrangler launches workerd/esbuild descendants; stop the whole process group,
  // not only the npx launcher, before another test reuses the local D1 directory.
  if (process.platform !== "win32" && child.pid) signalGroup("SIGKILL");
}

if (!ready) process.exitCode = 1;
