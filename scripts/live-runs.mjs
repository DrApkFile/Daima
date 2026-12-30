// Measured handovers on a real Fly.io Sprite. This CI runner plays the laptop; the live Sprite plays the
// stand-in. Updates the Sprite in place, then runs RUNS handovers with power cuts at different moments,
// then one judge-demo run through the public page. Prints one JSON record between RUNS_JSON markers
// (copied into runs/ by hand: artifact downloads are blocked where this project is built).
// Never prints the Sprites token, the org name or the warden secret.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const RUNS = Number(process.env.RUNS || 5);
const CUTS = [18, 31, 24, 38, 27, 35, 21, 29]; // seconds after start: spread over the job, fixed so reruns compare
const JOB = { TRAIN_STEPS: "1200", TRAIN_SLEEP: "0.05", TRAIN_CKPT_EVERY: "50" };
const SPRITE = process.env.DAIMA_SPRITE || "daima-daima-live";
const TAKEOVER_MS = Number(process.env.DAIMA_TAKEOVER_MS || 45000);
const root = process.cwd();
const cli = join(root, "dist/cli.js");
const base = "/tmp/daima-runs";
const t0 = Date.now();
const log = (m) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const pct = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)] : null);
const env = { ...process.env, ...JOB, DAIMA_SPRITE: SPRITE, DAIMA_TAKEOVER_MS: String(TAKEOVER_MS), DAIMA_PASS_ENV: Object.keys(JOB).join(",") };
const fresh = (name) => {
  const dir = join(base, name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(root, "examples/train"), dir, { recursive: true });
  return dir;
};

rmSync(base, { recursive: true, force: true });
mkdirSync(base, { recursive: true });

// Reference: the same job, never interrupted.
const refDir = fresh("reference");
execFileSync("python3", ["train.py"], { cwd: refDir, env: { ...env, TRAIN_SLEEP: "0" } });
const reference = sha(join(refDir, "results/model.json"));
log(`reference model sha256 ${reference.slice(0, 16)}…`);

log(`updating Sprite ${SPRITE} in place`);
const setupDir = fresh("setup");
execFileSync("node", [cli, "setup"], { cwd: setupDir, env, stdio: ["ignore", "ignore", "inherit"] });
const config = JSON.parse(readFileSync(join(setupDir, ".daima/config.json"), "utf8"));
const H = { "x-daima-secret": config.secret };
const api = async (path, init = {}) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(new URL(path, config.url), { ...init, headers: { ...H, ...(init.headers || {}) }, signal: AbortSignal.timeout(15000) });
      return r;
    } catch (e) {
      if (i >= 4) throw e;
      await sleep(1000);
    }
  }
};
const status = async () => (await api("status")).json();
log("Sprite ready");

const records = [];
for (let i = 0; i < RUNS; i++) {
  const cutAfter = CUTS[i % CUTS.length];
  const dir = fresh(`run-${i + 1}`);
  mkdirSync(join(dir, ".daima"), { recursive: true });
  cpSync(join(setupDir, ".daima/config.json"), join(dir, ".daima/config.json"));
  const rec = { run: i + 1, cutAfterS: cutAfter };
  log(`run ${i + 1}: starting on the 'laptop', power cut planned at ${cutAfter}s`);
  const startedAt = Date.now();
  const laptop = spawn("node", [cli, "run", "--", "python3", "train.py"], { cwd: dir, env, detached: true, stdio: "ignore" });
  await sleep(cutAfter * 1000);
  const p = existsSync(join(dir, "progress.json")) ? JSON.parse(readFileSync(join(dir, "progress.json"), "utf8")) : null;
  const before = await status();
  rec.stepAtCut = p?.step ?? null;
  rec.checkpointAtCut = before.state.committedSeq;
  const cutAt = Date.now();
  process.kill(-laptop.pid, "SIGKILL"); // the light goes: agent, heartbeats and job together
  log(`run ${i + 1}: power cut at step ${rec.stepAtCut}, Sprite holds checkpoint ${rec.checkpointAtCut}`);
  let s = before;
  let observedAt = null;
  while (Date.now() - cutAt < 180000) {
    await sleep(500);
    s = await status();
    if (s.state.owner !== "laptop") {
      observedAt = Date.now();
      break;
    }
  }
  rec.ownerAfterCut = s.state.owner;
  rec.takeoverAt = s.state.takeoverAt;
  rec.lastBeatAt = s.state.lastBeatAt;
  rec.silenceMs = s.state.takeoverAt && s.state.lastBeatAt ? s.state.takeoverAt - s.state.lastBeatAt : null; // Sprite clock only
  rec.takeoverDelayMs = s.state.takeoverAt ? s.state.takeoverAt - cutAt : null; // runner clock to Sprite clock (both NTP)
  rec.observedDelayMs = observedAt ? observedAt - cutAt : null; // runner clock only, includes polling
  while (s.state.owner === "sprite" && Date.now() - cutAt < 400000) {
    await sleep(2000);
    s = await status();
  }
  rec.finalOwner = s.state.owner;
  const tl = s.timeline || [];
  const jobStart = [...tl].reverse().find((e) => e.kind === "job_start");
  const results = [...tl].reverse().find((e) => e.kind === "results");
  rec.spriteSeconds = jobStart && results && results.at >= jobStart.at ? Math.round((results.at - jobStart.at) / 100) / 10 : null;
  const jobLog = await (await api("log")).text();
  const m = [...jobLog.matchAll(/\[sprite\] resumed at step (\d+)/g)].pop();
  rec.resumedFromStep = m ? Number(m[1]) : null;
  rec.stepsRedone = rec.resumedFromStep !== null && rec.stepAtCut !== null ? Math.max(0, rec.stepAtCut - rec.resumedFromStep) : null;
  execFileSync("node", [cli, "pull"], { cwd: dir, env, stdio: "ignore" });
  rec.sha256 = existsSync(join(dir, "results/model.json")) ? sha(join(dir, "results/model.json")) : null;
  rec.identical = rec.sha256 === reference;
  rec.wallSeconds = Math.round((Date.now() - startedAt) / 1000);
  rec.publishedNote = results ? results.detail.replace(/outbox\/[0-9TZ-]+/, "outbox/<time>") : null;
  records.push(rec);
  log(`run ${i + 1}: ${JSON.stringify(rec)}`);
}

// One judge run through the public page, with no secret.
log("judge demo: start through the public page");
let demo = null;
try {
  const pub = (path, init) => fetch(new URL(path, config.url), { ...init, signal: AbortSignal.timeout(15000) });
  const st = await pub("try/start", { method: "POST" });
  log(`judge demo start answered ${st.status}`);
  if (st.ok) {
    await sleep(6000);
    await pub("try/plug", { method: "POST" });
    for (let i = 0; i < 90; i++) {
      await sleep(1000);
      const j = await (await pub("try/state.json")).json();
      if (["done", "failed", "timeout"].includes(j.phase)) {
        demo = { phase: j.phase, ...j.run };
        break;
      }
    }
  }
} catch (e) {
  demo = { error: String(e).slice(0, 200) };
}
log(`judge demo: ${JSON.stringify(demo)}`);

const ok = records.filter((r) => r.finalOwner === "done");
const num = (k) => ok.flatMap((r) => (typeof r[k] === "number" ? [r[k]] : []));
const out = {
  kind: "daima-live-handovers",
  when: new Date(t0).toISOString(),
  manifest: {
    commit: process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"]).toString().trim(),
    workflowRun: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
    files: Object.fromEntries(["dist/warden/main.js", "dist/cli.js", "dist/demo-laptop.js", "examples/train/train.py"].map((f) => [f, sha(join(root, f))])),
    laptop: `GitHub Actions runner (${process.env.RUNNER_OS || "?"}, ${process.env.ImageOS || "?"}), talking to the Sprite's public URL over the internet`,
    sprite: SPRITE,
    job: JOB,
    takeoverAfterMs: TAKEOVER_MS,
    heartbeatMs: 5000,
    syncMs: 10000,
    referenceSha256: reference,
  },
  summary: {
    runs: records.length,
    finished: ok.length,
    identical: records.filter((r) => r.identical).length,
    takeoverDelayMs: { p50: pct(num("takeoverDelayMs"), 50), p95: pct(num("takeoverDelayMs"), 95), max: num("takeoverDelayMs").length ? Math.max(...num("takeoverDelayMs")) : null },
    silenceMs: { p50: pct(num("silenceMs"), 50), p95: pct(num("silenceMs"), 95) },
    observedDelayMs: { p50: pct(num("observedDelayMs"), 50), p95: pct(num("observedDelayMs"), 95) },
    stepsRedone: { p50: pct(num("stepsRedone"), 50), max: num("stepsRedone").length ? Math.max(...num("stepsRedone")) : null },
    spriteSecondsPerHandover: { p50: pct(num("spriteSeconds"), 50), total: Math.round(num("spriteSeconds").reduce((a, b) => a + b, 0) * 10) / 10 },
  },
  runs: records,
  judgeDemo: demo,
};
console.log("RUNS_JSON_BEGIN");
console.log(JSON.stringify(out));
console.log("RUNS_JSON_END");
if (ok.length !== records.length || out.summary.identical !== records.length) process.exit(1);
