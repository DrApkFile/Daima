// Installs the current build onto the live Sprite in place (same URL, same disk) and checks the public page.
// Prints nothing secret.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "daima-deploy-"));
cpSync("examples/train", dir, { recursive: true });
const env = { ...process.env, DAIMA_SPRITE: process.env.DAIMA_SPRITE || "daima-daima-live" };
execFileSync("node", [join(process.cwd(), "dist/cli.js"), "setup"], { cwd: dir, env, stdio: ["ignore", "ignore", "inherit"] });
const { url } = JSON.parse(readFileSync(join(dir, ".daima/config.json"), "utf8"));
const get = async (p) => {
  const r = await fetch(new URL(p, url), { signal: AbortSignal.timeout(20000) });
  return { status: r.status, text: await r.text() };
};
const page = await get("");
const state = await get("try/state.json");
const runs = await get("runs.json");
console.log("PAGE", page.status, /Pull the plug/.test(page.text) ? "has the demo" : "MISSING the demo", page.text.length, "bytes");
console.log("STATE", state.status, state.text.slice(0, 200));
console.log("RUNS", runs.status, runs.text.slice(0, 200));
console.log("HEALTH", (await get("healthz")).text);
if (page.status !== 200 || state.status !== 200) process.exit(1);
