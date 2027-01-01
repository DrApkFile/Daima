// The judge's "Pull the plug" button. Each run is a real handover with Daima's real code: a separate
// laptop process runs the real LaptopAgent and the real training job against a Warden of its own (on
// 127.0.0.1, its own throwaway secret); pressing the button SIGKILLs the laptop's whole process group,
// and that Warden notices the silence and finishes the job. Limits keep a public button cheap.
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { appendFile, cp, mkdir, readFile, readlink, realpath, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { sha256 } from "../manifest.js";
import { Warden } from "./warden.js";

const run = promisify(execFile);

export interface DemoOptions {
  /** Where the demo keeps its runs (cleared per run) and its record of past runs. */
  readonly home: string;
  /** Folder with the job (train.py), copied fresh for every run. */
  readonly jobDir: string;
  /** Starts the laptop process; gets DAIMA_DEMO_URL, DAIMA_DEMO_SECRET, DAIMA_DEMO_DIR and the TRAIN_* settings. */
  readonly laptopCommand: readonly string[];
  readonly python?: string;
  readonly job?: { readonly steps: number; readonly sleep: number; readonly every: number };
  readonly takeoverAfterMs?: number;
  readonly autoPlugMs?: number;
  readonly runTimeoutMs?: number;
  readonly cooldownMs?: number;
  readonly dailyCap?: number;
  readonly keepAwakeCommand?: readonly string[] | null;
  /** Where a finished demo run's results go (the live page sends them to Box through the Sprites connector). */
  readonly publish?: (resultsDir: string) => Promise<string | null>;
  readonly now?: () => number;
}

export type Phase = "idle" | "laptop" | "cut" | "sprite" | "done" | "failed" | "timeout";

export interface RunRecord {
  id: string;
  startedAt: number;
  outcome?: "handover" | "finished_on_laptop" | "failed" | "timeout";
  cutAt?: number;
  cutBy?: "judge" | "auto";
  stepAtCut?: number | null;
  checkpointAtCut?: number;
  lastBeatAt?: number | null;
  takeoverAt?: number | null;
  /** From the cut to the Sprite deciding to take over (one clock, this machine). */
  takeoverDelayMs?: number | null;
  /** From the laptop's last heartbeat to the takeover. */
  silenceMs?: number | null;
  resumedFromStep?: number | null;
  stepsRedone?: number | null;
  finishedAt?: number;
  spriteSeconds?: number | null;
  sha256?: string | null;
  referenceSha256?: string | null;
  identical?: boolean;
  takeoverAfterMs?: number;
}

const readJson = (path: string) => readFile(path, "utf8").then((t) => JSON.parse(t) as Record<string, unknown>).catch(() => null);

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  // Nearest rank: the smallest value with at least p% of the values at or below it.
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

export class JudgeDemo {
  private phase: Phase = "idle";
  private rec: RunRecord | null = null;
  private inner: Warden | null = null;
  private server: Server | null = null;
  private laptop: ChildProcess | null = null;
  private timers: NodeJS.Timeout[] = [];
  private lastEndedAt = 0;
  private reference: Promise<string | null> | null = null;
  private frozenTimeline: { at: number; kind: string; detail: string }[] = [];
  private finishing = false;
  /** Set before the first await in start(), so two presses at once can't both start a run. */
  private starting = false;
  private readonly now: () => number;
  private readonly cfg: Required<Omit<DemoOptions, "keepAwakeCommand" | "now" | "publish">> & { keepAwakeCommand: readonly string[] | null; publish: DemoOptions["publish"] };

  constructor(o: DemoOptions) {
    this.now = o.now ?? Date.now;
    this.cfg = {
      home: o.home,
      jobDir: o.jobDir,
      laptopCommand: o.laptopCommand,
      python: o.python ?? "python3",
      job: o.job ?? { steps: 400, sleep: 0.075, every: 20 },
      takeoverAfterMs: o.takeoverAfterMs ?? 8000,
      autoPlugMs: o.autoPlugMs ?? 15_000,
      runTimeoutMs: o.runTimeoutMs ?? 150_000,
      cooldownMs: o.cooldownMs ?? 10_000,
      dailyCap: o.dailyCap ?? 40,
      keepAwakeCommand: o.keepAwakeCommand ?? null,
      publish: o.publish,
    };
  }

  private get runDir() {
    return join(this.cfg.home, "run");
  }
  private get laptopDir() {
    return join(this.runDir, "laptop");
  }
  private get spriteHome() {
    return join(this.cfg.home, "run", "sprite");
  }

  /** Clears anything a previous warden process left running mid-demo. */
  async init(): Promise<void> {
    await mkdir(this.cfg.home, { recursive: true });
    const active = await readJson(join(this.cfg.home, "active.json"));
    const runDir = await realpath(this.runDir).catch(() => null);
    for (const pid of [active?.laptopPid, Number(await readFile(join(this.spriteHome, "job.pid"), "utf8").catch(() => ""))]) {
      if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 1 || runDir === null) continue;
      // Only a process that is really working in the demo's run folder (pids get reused).
      const cwd = await readlink(`/proc/${pid}/cwd`).catch(() => null);
      if (cwd === null || !(cwd === runDir || cwd.startsWith(runDir + sep))) continue;
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
    await rm(join(this.cfg.home, "active.json"), { force: true });
    await rm(this.runDir, { recursive: true, force: true });
  }

  private env(extra: Record<string, string>): NodeJS.ProcessEnv {
    const out: NodeJS.ProcessEnv = {};
    for (const k of ["PATH", "HOME", "LANG", "TMPDIR"]) if (process.env[k]) out[k] = process.env[k];
    return { ...out, ...extra };
  }

  private jobEnv(): Record<string, string> {
    const j = this.cfg.job;
    return { TRAIN_STEPS: String(j.steps), TRAIN_SLEEP: String(j.sleep), TRAIN_CKPT_EVERY: String(j.every) };
  }

  /** sha256 of results/model.json from the same job run straight through, never interrupted. */
  private computeReference(): Promise<string | null> {
    return (async () => {
      const trainSha = sha256(await readFile(join(this.cfg.jobDir, "train.py")));
      const key = JSON.stringify({ ...this.cfg.job, trainSha });
      const cached = await readJson(join(this.cfg.home, "reference.json"));
      if (cached?.key === key && typeof cached.sha256 === "string") return cached.sha256;
      const dir = join(this.cfg.home, "reference");
      await rm(dir, { recursive: true, force: true });
      await cp(this.cfg.jobDir, dir, { recursive: true });
      await run(this.cfg.python, ["train.py"], { cwd: dir, env: this.env({ ...this.jobEnv(), TRAIN_SLEEP: "0" }), timeout: 120_000 });
      const sha = sha256(await readFile(join(dir, "results/model.json")));
      await writeFile(join(this.cfg.home, "reference.json"), JSON.stringify({ key, sha256: sha }));
      return sha;
    })().catch(() => null);
  }

  private async runsToday(): Promise<RunRecord[]> {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    return (await this.history()).filter((r) => new Date(r.startedAt).toISOString().slice(0, 10) === day);
  }

  async history(): Promise<RunRecord[]> {
    const text = await readFile(join(this.cfg.home, "runs.jsonl"), "utf8").catch(() => "");
    return text.split("\n").filter(Boolean).flatMap((l) => {
      try {
        return [JSON.parse(l) as RunRecord];
      } catch {
        return [];
      }
    });
  }

  private busy(): boolean {
    return this.phase === "laptop" || this.phase === "cut" || this.phase === "sprite";
  }

  async start(): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.busy() || this.finishing || this.starting) return { status: 409, body: { error: "A run is already going. Watch this one; you can start the next when it ends." } };
    const wait = this.lastEndedAt + this.cfg.cooldownMs - this.now();
    if (wait > 0) return { status: 429, body: { error: "Just finished one. Try again in a few seconds.", retryAfterMs: wait } };
    this.starting = true;
    try {
      if ((await this.runsToday()).length >= this.cfg.dailyCap) return { status: 429, body: { error: "Today's demo runs are used up (they run on a free Fly.io credit). The recorded runs below are real." } };
      this.phase = "laptop";
    } finally {
      this.starting = false;
    }

    const id = new Date(this.now()).toISOString();
    this.rec = { id, startedAt: this.now(), takeoverAfterMs: this.cfg.takeoverAfterMs };
    this.frozenTimeline = [];
    this.reference ??= this.computeReference();
    try {
      await rm(this.runDir, { recursive: true, force: true });
      await mkdir(this.laptopDir, { recursive: true });
      await cp(this.cfg.jobDir, this.laptopDir, { recursive: true });
      const secret = randomBytes(24).toString("base64url");
      const inner = new Warden({
        home: this.spriteHome,
        secret,
        config: { takeoverAfterMs: this.cfg.takeoverAfterMs, maxRestarts: 1 },
        tickMs: 250,
        keepAwakeCommand: this.cfg.keepAwakeCommand,
        keepAwakeRenewMs: 30_000,
        publish: this.cfg.publish,
      });
      await inner.load();
      const { api } = inner.listen(0, null, "127.0.0.1");
      await new Promise<void>((r) => (api.listening ? r() : api.once("listening", () => r())));
      this.inner = inner;
      this.server = api;
      const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}/`;
      const log = createWriteStream(join(this.runDir, "laptop.log"));
      const child = spawn(this.cfg.laptopCommand[0]!, this.cfg.laptopCommand.slice(1), {
        cwd: this.laptopDir,
        env: this.env({
          ...this.jobEnv(),
          DAIMA_DEMO_URL: url,
          DAIMA_DEMO_SECRET: secret,
          DAIMA_DEMO_DIR: this.laptopDir,
          // Several beats inside one takeover window, so only a real cut looks like silence.
          DAIMA_DEMO_BEAT_MS: String(Math.min(1000, Math.floor(this.cfg.takeoverAfterMs / 5))),
          DAIMA_DEMO_SYNC_MS: String(Math.min(1500, Math.floor(this.cfg.takeoverAfterMs / 3))),
          ...(this.cfg.python !== "python3" ? { DAIMA_DEMO_PYTHON: this.cfg.python } : {}),
        }),
        stdio: ["ignore", "pipe", "pipe"],
        detached: true, // its own process group: pulling the plug kills the agent and the job together
      });
      child.stdout?.pipe(log);
      child.stderr?.pipe(log);
      this.laptop = child;
      child.on("exit", () => {
        if (this.laptop === child) this.laptop = null;
      });
      await writeFile(join(this.cfg.home, "active.json"), JSON.stringify({ laptopPid: child.pid }));
      if (this.cfg.keepAwakeCommand?.length) {
        const k = spawn(this.cfg.keepAwakeCommand[0]!, this.cfg.keepAwakeCommand.slice(1), { stdio: "ignore" });
        k.on("error", () => undefined);
      }
      this.timers.push(setTimeout(() => void this.plug("auto"), this.cfg.autoPlugMs));
      this.timers.push(setTimeout(() => void this.finish("timeout"), this.cfg.runTimeoutMs));
      this.timers.push(setInterval(() => void this.watch(), 250));
      return { status: 200, body: { ok: true, id } };
    } catch (err) {
      await this.finish("failed");
      return { status: 500, body: { error: `Could not start the demo: ${String((err as Error).message).slice(0, 100)}` } };
    }
  }

  async plug(by: "judge" | "auto"): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.phase !== "laptop" || !this.rec) return { status: 409, body: { error: "There is no laptop running right now. Press Start first." } };
    // Phase and cut time are set before anything waits, so a judge's press and the auto-plug can't both cut.
    this.phase = "cut";
    this.rec.cutAt = this.now();
    this.rec.cutBy = by;
    this.rec.checkpointAtCut = this.inner?.status().state.committedSeq ?? 0;
    const child = this.laptop;
    if (child?.pid) {
      try {
        process.kill(-child.pid, "SIGKILL"); // the light goes: agent, heartbeats and job die together, nothing tidied
      } catch {
        child.kill("SIGKILL");
      }
    }
    const p = await readJson(join(this.laptopDir, "progress.json"));
    this.rec.stepAtCut = typeof p?.step === "number" ? p.step : null;
    return { status: 200, body: { ok: true } };
  }

  private async watch(): Promise<void> {
    if (!this.inner || !this.rec || this.finishing) return;
    const s = this.inner.status().state;
    if (s.owner === "sprite" && (this.phase === "cut" || this.phase === "laptop")) {
      this.phase = "sprite";
      this.rec.takeoverAt = s.takeoverAt;
      this.rec.lastBeatAt = s.lastBeatAt;
      this.rec.takeoverDelayMs = s.takeoverAt !== null && this.rec.cutAt ? s.takeoverAt - this.rec.cutAt : null;
      this.rec.silenceMs = s.takeoverAt !== null && s.lastBeatAt !== null ? s.takeoverAt - s.lastBeatAt : null;
      const ck = await readJson(join(this.inner.workspace, "ckpt/latest.json"));
      this.rec.resumedFromStep = typeof ck?.step === "number" ? ck.step : 0;
      this.rec.stepsRedone = this.rec.stepAtCut != null ? Math.max(0, this.rec.stepAtCut - this.rec.resumedFromStep) : null;
    }
    if (s.owner === "done") await this.finish(this.phase === "laptop" ? "finished_on_laptop" : "handover");
    else if (s.owner === "failed") await this.finish("failed");
  }

  private async finish(outcome: NonNullable<RunRecord["outcome"]>): Promise<void> {
    if (this.finishing || !this.rec || !this.busy()) return;
    this.finishing = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    const rec = this.rec;
    rec.outcome = outcome;
    rec.finishedAt = this.now();
    if (this.laptop?.pid) {
      try {
        process.kill(-this.laptop.pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
    if (this.inner) {
      // The lease says "done" before the warden has run its finishing actions (save results, send them to Box,
      // release the keep-awake). Wait for the results line so the page shows where the results went.
      if ((outcome === "handover" || outcome === "finished_on_laptop") && this.cfg.publish) {
        const until = this.now() + 30_000;
        while (this.now() < until && !this.inner.publicTimeline().some((e) => e.kind === "results")) await new Promise((r) => setTimeout(r, 200));
        await new Promise((r) => setTimeout(r, 300));
      }
      this.frozenTimeline = this.inner.publicTimeline();
      if (outcome === "handover" || outcome === "finished_on_laptop") {
        const dir = outcome === "handover" ? this.inner.workspace : this.laptopDir;
        const got = await readFile(join(dir, "results/model.json")).then(sha256).catch(() => null);
        rec.sha256 = got;
        rec.referenceSha256 = await (this.reference ?? Promise.resolve(null));
        rec.identical = got !== null && got === rec.referenceSha256;
        if (outcome === "handover" && rec.takeoverAt) rec.spriteSeconds = Math.round((rec.finishedAt - rec.takeoverAt) / 100) / 10;
      }
      await this.inner.close().catch(() => undefined);
      this.server?.close();
    }
    this.inner = null;
    this.server = null;
    await appendFile(join(this.cfg.home, "runs.jsonl"), JSON.stringify(rec) + "\n").catch(() => undefined);
    await rm(join(this.cfg.home, "active.json"), { force: true });
    // The record is written before the run shows as ended, so the next start sees it in the daily count.
    this.lastEndedAt = this.now();
    this.finishing = false;
    this.phase = outcome === "handover" || outcome === "finished_on_laptop" ? "done" : outcome === "timeout" ? "timeout" : "failed";
  }

  async state(): Promise<Record<string, unknown>> {
    const inner = this.inner?.status();
    const laptopProgress = await readJson(join(this.laptopDir, "progress.json"));
    const spriteProgress = await readJson(join(this.spriteHome, "workspace", "progress.json"));
    const today = await this.runsToday();
    return {
      now: this.now(),
      phase: this.phase,
      run: this.rec,
      laptop: { alive: this.laptop !== null && this.phase === "laptop", progress: laptopProgress },
      sprite: inner ? { owner: inner.state.owner, epoch: inner.state.epoch, committedSeq: inner.state.committedSeq, lastBeatAt: inner.state.lastBeatAt, progress: spriteProgress } : { owner: null, progress: spriteProgress },
      timeline: this.inner ? this.inner.publicTimeline() : this.frozenTimeline,
      config: { takeoverAfterMs: this.cfg.takeoverAfterMs, autoPlugMs: this.cfg.autoPlugMs, steps: this.cfg.job.steps, checkpointEvery: this.cfg.job.every },
      limits: { runsToday: today.length, dailyCap: this.cfg.dailyCap, cooldownLeftMs: Math.max(0, this.lastEndedAt + this.cfg.cooldownMs - this.now()) },
    };
  }

  async summary(): Promise<Record<string, unknown>> {
    const all = await this.history();
    const handovers = all.filter((r) => r.outcome === "handover");
    const delays = handovers.flatMap((r) => (typeof r.takeoverDelayMs === "number" ? [r.takeoverDelayMs] : []));
    const silences = handovers.flatMap((r) => (typeof r.silenceMs === "number" ? [r.silenceMs] : []));
    return {
      runs: all.length,
      handovers: handovers.length,
      identical: handovers.filter((r) => r.identical).length,
      takeoverAfterMs: this.cfg.takeoverAfterMs,
      takeoverDelayMs: { p50: percentile(delays, 50), p95: percentile(delays, 95) },
      silenceMs: { p50: percentile(silences, 50), p95: percentile(silences, 95) },
      recent: all.slice(-10).reverse(),
    };
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://demo");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    // Ignore any body: these buttons take no input.
    req.resume();
    if (req.method === "GET" && url.pathname === "/try/state.json") return send(200, await this.state());
    if (req.method === "GET" && url.pathname === "/runs.json") return send(200, await this.summary());
    if (req.method === "POST" && url.pathname === "/try/start") {
      const r = await this.start();
      return send(r.status, r.body);
    }
    if (req.method === "POST" && url.pathname === "/try/plug") {
      const r = await this.plug("judge");
      return send(r.status, r.body);
    }
    send(404, { error: "not found" });
  }

  async close(): Promise<void> {
    if (this.busy()) await this.finish("failed");
  }
}
