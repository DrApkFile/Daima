// The warden runs on the Sprite. It holds the lease, keeps the Sprite's copy of the workspace,
// watches for the laptop's heartbeat and, when it stops, runs the job itself from the last checkpoint.
import { spawn, type ChildProcess } from "node:child_process";
import { createReadStream } from "node:fs";
import { appendFile, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { decide, INITIAL, type Action, type Config, type Event, type LeaseState, type Reply } from "../lease.js";
import { safePath, scan, sha256 } from "../manifest.js";
import { renderPage } from "./page.js";

export interface WardenOptions {
  readonly home: string;
  readonly secret: string;
  readonly config: Config;
  readonly now?: () => number;
  /** Command used to hold the Sprite awake while it runs the job; null where there is no Sprite (tests). */
  readonly keepAwakeCommand?: readonly string[] | null;
  readonly notify?: (message: string) => Promise<void>;
  readonly publish?: (resultsDir: string) => Promise<string | null>;
  readonly tickMs?: number;
}

export interface TimelineEntry {
  readonly at: number;
  readonly kind: string;
  readonly detail: string;
}

interface JobSpec {
  readonly command: readonly string[];
  /** Settings the job needs, sent by the laptop so the Sprite runs the same job (e.g. TRAIN_STEPS). */
  readonly env?: Readonly<Record<string, string>>;
}

/** Only plain upper-case names, never Daima's own or ones that change how programs load. */
export function cleanEnv(raw: unknown): Record<string, string> | null {
  if (raw === undefined) return {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 50) return null;
  for (const [k, v] of entries) {
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(k) || /^(DAIMA_|LD_|NODE_OPTIONS$|PATH$|HOME$|PYTHONPATH$|PYTHONSTARTUP$)/.test(k)) return null;
    if (typeof v !== "string" || v.length > 2000) return null;
    out[k] = v;
  }
  return out;
}

const MAX_BODY = 95 * 1024 * 1024;

export class Warden {
  private state: LeaseState = INITIAL;
  private spec: JobSpec | null = null;
  private child: ChildProcess | null = null;
  private awakeTimer: NodeJS.Timeout | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private timeline: TimelineEntry[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  readonly workspace: string;
  private readonly staging: string;
  private readonly now: () => number;

  constructor(private readonly o: WardenOptions) {
    this.workspace = join(o.home, "workspace");
    this.staging = join(o.home, "staging");
    this.now = o.now ?? Date.now;
  }

  async load(): Promise<void> {
    await mkdir(this.workspace, { recursive: true });
    await mkdir(this.staging, { recursive: true });
    try {
      const saved = JSON.parse(await readFile(join(this.o.home, "state.json"), "utf8")) as { state: LeaseState; spec: JobSpec | null };
      this.state = saved.state;
      this.spec = saved.spec;
    } catch {
      /* first start */
    }
    try {
      this.timeline = (await readFile(join(this.o.home, "timeline.jsonl"), "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as TimelineEntry);
    } catch {
      /* none yet */
    }
    // A Sprite that slept or restarted while it owned the job picks the job back up.
    if (this.state.owner === "sprite" && this.spec) await this.run([{ kind: "keep_awake" }, { kind: "start_job", resume: true, epoch: this.state.epoch }]);
  }

  status() {
    return { state: this.state, running: this.child !== null, command: this.spec?.command ?? null, timeline: this.timeline.slice(-50) };
  }

  /** Every event goes through one queue, so decisions never interleave. */
  private apply(e: Event): Promise<Reply | undefined> {
    const next = this.queue.then(async () => {
      const step = decide(this.state, e, this.o.config);
      const changed = step.state !== this.state;
      this.state = step.state;
      if (changed) await this.save();
      await this.run(step.actions);
      return step.reply;
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async save(): Promise<void> {
    const file = join(this.o.home, "state.json");
    await writeFile(file + ".tmp", JSON.stringify({ state: this.state, spec: this.spec }));
    await rename(file + ".tmp", file);
  }

  private async log(kind: string, detail: string): Promise<void> {
    const entry = { at: this.now(), kind, detail };
    this.timeline.push(entry);
    await appendFile(join(this.o.home, "timeline.jsonl"), JSON.stringify(entry) + "\n");
  }

  private async run(actions: readonly Action[]): Promise<void> {
    for (const a of actions) {
      switch (a.kind) {
        case "start_job":
          await this.startJob(a.resume, a.epoch);
          break;
        case "stop_job":
          await this.stopJob();
          break;
        case "keep_awake":
          this.holdAwake();
          break;
        case "release_awake":
          if (this.awakeTimer) clearInterval(this.awakeTimer);
          this.awakeTimer = null;
          await this.log("awake", "Sprite allowed to sleep again");
          break;
        case "notify":
          await this.log("notify", a.message);
          await this.o.notify?.(a.message).catch((err: unknown) => this.log("notify_failed", String(err)));
          break;
        case "publish_results": {
          const where = await this.o.publish?.(join(this.workspace, "results")).catch((err: unknown) => {
            void this.log("publish_failed", String(err));
            return null;
          });
          await this.log("results", where ? `Results published: ${where}` : "Results kept on the Sprite");
          break;
        }
        case "apply_commit":
          await this.log("checkpoint", `Checkpoint ${a.seq} from epoch ${a.epoch} saved on the Sprite`);
          break;
      }
    }
  }

  private holdAwake(): void {
    const cmd = this.o.keepAwakeCommand;
    if (!cmd || cmd.length === 0 || this.awakeTimer) return;
    const renew = () => {
      const p = spawn(cmd[0]!, cmd.slice(1), { stdio: "ignore" });
      p.on("error", (err) => void this.log("awake_failed", String(err)));
    };
    renew();
    this.awakeTimer = setInterval(renew, 10 * 60 * 1000);
    void this.log("awake", "Holding the Sprite awake while it runs the job");
  }

  private async startJob(resume: boolean, epoch: number): Promise<void> {
    if (!this.spec || this.child) return;
    const [cmd, ...args] = this.spec.command;
    if (!cmd) return;
    await this.log("job_start", `${resume ? "Resuming" : "Starting"} ${this.spec.command.join(" ")} on the Sprite (epoch ${epoch})`);
    const out = await import("node:fs").then((fs) => fs.createWriteStream(join(this.o.home, "job.log"), { flags: "a" }));
    const child = spawn(cmd, args, {
      cwd: this.workspace,
      env: { ...process.env, ...(this.spec.env ?? {}), DAIMA_RESUME: resume ? "1" : "0", DAIMA_WHERE: "sprite", DAIMA_WORKSPACE: this.workspace },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.pipe(out);
    child.stderr?.pipe(out);
    this.child = child;
    child.on("exit", (code, signal) => {
      this.child = null;
      if (signal === "SIGTERM" && this.state.owner !== "sprite") return; // stopped for a take-back
      void this.apply({ kind: "job_exited", code: code ?? 1, now: this.now() });
    });
    child.on("error", (err) => void this.log("job_error", String(err)));
  }

  private async stopJob(): Promise<void> {
    const child = this.child;
    if (!child) return;
    await this.log("job_stop", "Stopping the job on the Sprite so the laptop can take it back");
    const exited = new Promise<void>((r) => child.once("exit", () => r()));
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
    await exited;
    clearTimeout(timer);
  }

  // ---- HTTP ----

  private authorised(req: IncomingMessage): boolean {
    const got = Buffer.from(String(req.headers["x-daima-secret"] ?? ""));
    const want = Buffer.from(this.o.secret);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://warden");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === "GET" && url.pathname === "/healthz") return send(200, { ok: true });
      // The read-only timeline page and its data are public; everything else needs the secret.
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/timeline.json" || url.pathname === "/progress.json")) return this.handlePublic(req, res);
      if (!this.authorised(req)) return send(401, { error: "unauthorised" });

      if (req.method === "GET" && url.pathname === "/status") return send(200, this.status());

      if (req.method === "POST" && url.pathname === "/start") {
        const body = (await readJson(req)) as { command?: unknown; env?: unknown };
        if (!Array.isArray(body.command) || body.command.length === 0 || !body.command.every((c) => typeof c === "string" && c.length < 1000)) {
          return send(400, { error: "command must be a non-empty list of strings" });
        }
        const env = cleanEnv(body.env);
        if (env === null) return send(400, { error: "env must be a small map of UPPER_CASE names to strings, without DAIMA_, LD_, PATH or HOME" });
        if (this.state.owner === "laptop" || this.state.owner === "sprite") return send(409, { error: "a job is already being watched", state: this.state });
        this.spec = { command: body.command as string[], env };
        await rm(this.workspace, { recursive: true, force: true });
        await mkdir(this.workspace, { recursive: true });
        await this.log("start", `Watching ${this.spec.command.join(" ")}`);
        return send(200, await this.apply({ kind: "start", now: this.now() }));
      }

      if (req.method === "POST" && url.pathname === "/beat") {
        const body = (await readJson(req)) as { epoch?: unknown };
        if (typeof body.epoch !== "number") return send(400, { error: "epoch must be a number" });
        return send(200, await this.apply({ kind: "beat", epoch: body.epoch, at: this.now() }));
      }

      if (req.method === "PUT" && url.pathname.startsWith("/stage/")) {
        const [, , epochStr, seqStr, ...rest] = url.pathname.split("/");
        const epoch = Number(epochStr);
        const seq = Number(seqStr);
        const path = safePath(decodeURIComponent(rest.join("/")));
        if (!Number.isInteger(epoch) || !Number.isInteger(seq) || !path) return send(400, { error: "bad stage path" });
        if (epoch !== this.state.epoch) return send(409, { kind: "fenced", epoch: this.state.epoch, owner: this.state.owner });
        const body = await readBody(req);
        const file = join(this.staging, String(epoch), String(seq), path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, body);
        return send(200, { ok: true, sha256: sha256(body) });
      }

      if (req.method === "POST" && url.pathname === "/commit") {
        const body = (await readJson(req)) as { epoch?: unknown; seq?: unknown; files?: unknown };
        const { epoch, seq, files } = body;
        if (typeof epoch !== "number" || typeof seq !== "number" || !Array.isArray(files)) return send(400, { error: "epoch, seq and files are required" });
        const entries: { path: string; sha256: string }[] = [];
        for (const f of files as { path?: unknown; sha256?: unknown }[]) {
          const p = typeof f.path === "string" ? safePath(f.path) : null;
          if (!p || typeof f.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(f.sha256)) return send(400, { error: "bad file entry" });
          entries.push({ path: p, sha256: f.sha256 });
        }
        // Check every staged file before anything moves, so a commit is all or nothing.
        if (epoch === this.state.epoch && seq > this.state.committedSeq) {
          for (const f of entries) {
            const staged = join(this.staging, String(epoch), String(seq), f.path);
            const got = await readFile(staged).then(sha256).catch(() => null);
            if (got !== f.sha256) return send(422, { error: `staged ${f.path} is missing or does not match its hash` });
          }
        }
        const reply = await this.apply({ kind: "commit", epoch, seq });
        if (reply?.kind === "ok" && this.state.committedSeq === seq) {
          for (const f of entries) {
            const dest = join(this.workspace, f.path);
            await mkdir(dirname(dest), { recursive: true });
            await copyFile(join(this.staging, String(epoch), String(seq), f.path), dest + ".daima-tmp");
            await rename(dest + ".daima-tmp", dest);
          }
          await rm(join(this.staging, String(epoch), String(seq)), { recursive: true, force: true });
        }
        return send(reply?.kind === "fenced" ? 409 : 200, reply);
      }

      if (req.method === "POST" && url.pathname === "/done") {
        const body = (await readJson(req)) as { epoch?: unknown; code?: unknown };
        if (typeof body.epoch !== "number" || typeof body.code !== "number") return send(400, { error: "epoch and code must be numbers" });
        const reply = await this.apply({ kind: "laptop_done", epoch: body.epoch, code: body.code });
        return send(reply?.kind === "fenced" ? 409 : 200, reply);
      }

      if (req.method === "POST" && url.pathname === "/take-back") {
        const body = (await readJson(req)) as { epoch?: unknown };
        if (typeof body.epoch !== "number") return send(400, { error: "epoch must be a number" });
        const reply = await this.apply({ kind: "take_back", epoch: body.epoch, now: this.now() });
        return send(reply?.kind === "fenced" ? 409 : 200, reply);
      }

      if (req.method === "GET" && url.pathname === "/manifest") return send(200, await scan(this.workspace));

      if (req.method === "GET" && url.pathname === "/file") {
        const p = safePath(url.searchParams.get("path") ?? "");
        if (!p) return send(400, { error: "bad path" });
        const full = join(this.workspace, p);
        const st = await stat(full).catch(() => null);
        if (!st?.isFile()) return send(404, { error: "no such file" });
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(st.size) });
        createReadStream(full).pipe(res);
        return;
      }

      if (req.method === "GET" && url.pathname === "/log") {
        const text = await readFile(join(this.o.home, "job.log"), "utf8").catch(() => "");
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end(text.slice(-20_000));
        return;
      }

      send(404, { error: "not found" });
    } catch (err) {
      if (err instanceof BodyTooLarge) return send(413, { error: "body too large" });
      send(500, { error: "warden error" });
      void this.log("warden_error", String(err));
    }
  }

  /** Read-only page for anyone with the public link: what happened, no controls, no secrets. */
  async handlePublic(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://page");
    if (url.pathname === "/timeline.json") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ owner: this.state.owner, epoch: this.state.epoch, committedSeq: this.state.committedSeq, lastBeatAt: this.state.lastBeatAt, now: this.now(), timeline: this.timeline.slice(-80) }));
      return;
    }
    if (url.pathname === "/progress.json") {
      const text = await readFile(join(this.workspace, "progress.json"), "utf8").catch(() => "null");
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(text);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(renderPage());
  }

  listen(port: number, publicPort: number | null): { api: Server; page: Server | null } {
    const api = createServer((req, res) => void this.handle(req, res)).listen(port);
    const page = publicPort === null ? null : createServer((req, res) => void this.handlePublic(req, res)).listen(publicPort);
    this.tickTimer = setInterval(() => void this.apply({ kind: "tick", now: this.now() }), this.o.tickMs ?? 2000);
    return { api, page };
  }

  async close(): Promise<void> {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.awakeTimer) clearInterval(this.awakeTimer);
    await this.stopJob();
    await this.queue;
  }

  /** For tests and the page: list result files. */
  async results(): Promise<string[]> {
    return readdir(join(this.workspace, "results")).catch(() => []);
  }
}

class BodyTooLarge extends Error {}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new BodyTooLarge();
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const buf = await readBody(req);
  if (buf.length > 1_000_000) throw new BodyTooLarge();
  try {
    return JSON.parse(buf.toString("utf8") || "{}");
  } catch {
    return {};
  }
}
