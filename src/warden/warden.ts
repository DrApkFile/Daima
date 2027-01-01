// The warden runs on the Sprite. It holds the lease, keeps the Sprite's copy of the workspace,
// watches for the laptop's heartbeat and, when it stops, runs the job itself from the last checkpoint.
import { spawn, type ChildProcess } from "node:child_process";
import { createReadStream } from "node:fs";
import { appendFile, mkdir, readFile, readdir, readlink, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { basename, dirname, join, sep } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { decide, INITIAL, type Action, type Config, type Event, type LeaseState, type Reply } from "../lease.js";
import { safePath, scan, sha256 } from "../manifest.js";
import { renderPage } from "./page.js";
import { renderClassicPage } from "./page-classic.js";

export interface WardenOptions {
  readonly home: string;
  readonly secret: string;
  readonly config: Config;
  readonly now?: () => number;
  /** Command used to hold the Sprite awake while it runs the job; null where there is no Sprite (tests). */
  readonly keepAwakeCommand?: readonly string[] | null;
  /** How often to renew the keep-awake lease while the job runs (the command's own duration must be longer). */
  readonly keepAwakeRenewMs?: number;
  readonly notify?: (message: string) => Promise<void>;
  readonly publish?: (resultsDir: string) => Promise<string | null>;
  readonly tickMs?: number;
  /** Public judge demo routes (/try/*, /runs.json), handled outside the secret check. */
  readonly demo?: { handle(req: IncomingMessage, res: ServerResponse): Promise<void> } | null;
}

export interface TimelineEntry {
  readonly at: number;
  readonly kind: string;
  readonly detail: string;
  /** What the public page shows instead of `detail`, when the detail may hold private text. */
  readonly public?: string;
}

/** Program and script name only: other arguments may carry keys or paths, so they never go public. */
export function publicCommand(argv: readonly string[]): string {
  const prog = basename(argv[0] ?? "job");
  const script = argv[1] && /^[\w./-]{1,80}\.(py|sh|js|mjs|ts|rb|r|jl|pl)$/i.test(argv[1]) ? ` ${basename(argv[1])}` : "";
  const more = argv.length > (script ? 2 : 1) ? " …" : "";
  return `${prog}${script}${more}`;
}

/** The job's environment: the warden's own, minus every Daima setting (the secret among them). */
export function jobEnv(base: NodeJS.ProcessEnv, spec: Readonly<Record<string, string>>, extra: Record<string, string>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (!k.startsWith("DAIMA_")) out[k] = v;
  return { ...out, ...spec, ...extra };
}

/** True when `full` resolves (through any symlinks in existing parents) to a place inside `root`. */
export async function inside(root: string, full: string): Promise<boolean> {
  const realRoot = await realpath(root);
  let probe = full;
  for (;;) {
    const real = await realpath(probe).catch(() => null);
    if (real !== null) return real === realRoot || real.startsWith(realRoot + sep);
    const up = dirname(probe);
    if (up === probe) return false;
    probe = up;
  }
}

interface Pending {
  readonly epoch: number;
  readonly seq: number;
  readonly entries: readonly { path: string; sha256: string }[];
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
  /** Commits whose files are verified and waiting to be applied inside the queue. */
  private pending = new Map<string, Pending>();
  private jobStartedAt: number | null = null;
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
    // A commit that was being applied when the warden stopped is finished from its staged files.
    const journal = await readFile(join(this.o.home, "commit-pending.json"), "utf8").then((t) => JSON.parse(t) as Pending).catch(() => null);
    if (journal) {
      await this.applyFiles(journal);
      await this.log("checkpoint", `Checkpoint ${journal.seq} finished applying after a restart`);
    }
    // A job process left over from before the restart must die first: never two copies on the Sprite.
    await this.killLeftover();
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
      const epochMoved = step.state.epoch !== this.state.epoch;
      this.state = step.state;
      if (changed) await this.save();
      if (epochMoved) await this.dropOldStaging();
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

  private async log(kind: string, detail: string, pub?: string): Promise<void> {
    const entry: TimelineEntry = pub === undefined ? { at: this.now(), kind, detail } : { at: this.now(), kind, detail, public: pub };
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
          await this.o.notify?.(a.message).catch((err: unknown) => this.log("notify_failed", String(err), "Notification failed (details private)"));
          break;
        case "publish_results": {
          const where = await this.o.publish?.(join(this.workspace, "results")).catch((err: unknown) => {
            void this.log("publish_failed", String(err), "Publishing failed (details private); results kept on the Sprite");
            return null;
          });
          const secs = this.jobStartedAt === null ? null : Math.round((this.now() - this.jobStartedAt) / 1000);
          await this.log("results", (where ?? "Results kept on the Sprite") + (secs !== null && this.state.owner === "done" ? ` (job ran ${secs}s on the Sprite)` : ""));
          break;
        }
        case "apply_commit": {
          // Applied here, inside the queue, so a takeover can never start the job on a half-copied workspace.
          const p = this.pending.get(`${a.epoch}:${a.seq}`);
          if (p) {
            await writeFile(join(this.o.home, "commit-pending.json"), JSON.stringify(p));
            await this.applyFiles(p);
          }
          await this.log("checkpoint", `Checkpoint ${a.seq} from epoch ${a.epoch} saved on the Sprite`);
          break;
        }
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
    this.awakeTimer = setInterval(renew, this.o.keepAwakeRenewMs ?? 60_000);
    void this.log("awake", "Holding the Sprite awake while it runs the job");
  }

  private async startJob(resume: boolean, epoch: number): Promise<void> {
    if (!this.spec || this.child) return;
    const [cmd, ...args] = this.spec.command;
    if (!cmd) return;
    const verb = resume ? `Resuming from checkpoint ${this.state.committedSeq}` : "Starting";
    await this.log("job_start", `${verb}: ${this.spec.command.join(" ")} on the Sprite (epoch ${epoch})`, `${verb}: ${publicCommand(this.spec.command)} on the Sprite (epoch ${epoch})`);
    const out = await import("node:fs").then((fs) => fs.createWriteStream(join(this.o.home, "job.log"), { flags: "a" }));
    const child = spawn(cmd, args, {
      cwd: this.workspace,
      env: jobEnv(process.env, this.spec.env ?? {}, { DAIMA_RESUME: resume ? "1" : "0", DAIMA_WHERE: "sprite", DAIMA_WORKSPACE: this.workspace }),
      stdio: ["ignore", "pipe", "pipe"],
      // Its own process group, so the whole job (and anything it starts) can be stopped together.
      detached: true,
    });
    child.stdout?.pipe(out);
    child.stderr?.pipe(out);
    this.child = child;
    this.jobStartedAt = this.now();
    if (child.pid) await writeFile(join(this.o.home, "job.pid"), String(child.pid));
    child.on("exit", (code, signal) => {
      this.child = null;
      void rm(join(this.o.home, "job.pid"), { force: true });
      if (signal === "SIGTERM" && this.state.owner !== "sprite") return; // stopped for a take-back
      void this.apply({ kind: "job_exited", code: code ?? 1, now: this.now() });
    });
    child.on("error", (err) => void this.log("job_error", String(err), "The job could not start (details private)"));
  }

  private killGroup(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(-pid, signal);
    } catch {
      try {
        process.kill(pid, signal);
      } catch {
        /* already gone */
      }
    }
  }

  /** Kills a job process group recorded by an earlier warden, if it is still running in our workspace. */
  private async killLeftover(): Promise<void> {
    const pid = Number(await readFile(join(this.o.home, "job.pid"), "utf8").catch(() => ""));
    if (!Number.isInteger(pid) || pid <= 1) return;
    // Only if that pid really is a job in this workspace (pids get reused).
    const cwd = await readlink(`/proc/${pid}/cwd`).catch(() => null);
    const ws = await realpath(this.workspace).catch(() => this.workspace);
    if (cwd !== null && (cwd === ws || cwd.startsWith(ws + sep))) {
      this.killGroup(pid, "SIGKILL");
      await this.log("job_stop", "Stopped a copy of the job left running from before the warden restarted");
    }
    await rm(join(this.o.home, "job.pid"), { force: true });
  }

  /** Copies a verified commit's staged files into the workspace, each by temp file and rename, then clears the journal. */
  private async applyFiles(p: Pending): Promise<void> {
    const dir = join(this.staging, String(p.epoch), String(p.seq));
    for (const f of p.entries) {
      const src = join(dir, f.path);
      const dest = join(this.workspace, f.path);
      const bytes = await readFile(src).catch(() => null);
      if (bytes === null) continue; // already applied in an earlier, interrupted run
      if (sha256(bytes) !== f.sha256) {
        await this.log("refused", `Refused ${f.path}: its staged copy changed after it was checked`, "Refused a file whose staged copy changed after it was checked");
        continue;
      }
      // Checked before any folder is made, so a symlink planted in the workspace can't redirect the write.
      if (!(await inside(this.workspace, dest))) {
        await this.log("refused", `Refused to write ${f.path}: it leads outside the workspace`, "Refused a file that leads outside the workspace");
        continue;
      }
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest + ".daima-tmp", bytes);
      await rename(dest + ".daima-tmp", dest);
    }
    await rm(dir, { recursive: true, force: true });
    await rm(join(this.o.home, "commit-pending.json"), { force: true });
    this.pending.delete(`${p.epoch}:${p.seq}`);
  }

  /** Uploads from an epoch that lost the lease can never be committed: free their space. */
  private async dropOldStaging(): Promise<void> {
    for (const name of await readdir(this.staging).catch(() => [] as string[])) {
      if (Number(name) < this.state.epoch) await rm(join(this.staging, name), { recursive: true, force: true });
    }
  }

  private async stopJob(): Promise<void> {
    const child = this.child;
    if (!child) return;
    await this.log("job_stop", "Stopping the job on the Sprite so the laptop can take it back");
    const exited = new Promise<void>((r) => child.once("exit", () => r()));
    if (child.pid) this.killGroup(child.pid, "SIGTERM");
    const timer = setTimeout(() => child.pid && this.killGroup(child.pid, "SIGKILL"), 15_000);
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
      if (this.o.demo && (url.pathname.startsWith("/try/") || url.pathname === "/runs.json")) return this.o.demo.handle(req, res);
      // The read-only timeline page and its data are public; everything else needs the secret.
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/classic" || url.pathname === "/timeline.json" || url.pathname === "/progress.json")) return this.handlePublic(req, res);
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
        await this.log("start", `Watching ${this.spec.command.join(" ")}`, `Watching ${publicCommand(this.spec.command)}`);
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
        let decoded = "";
        try {
          decoded = decodeURIComponent(rest.join("/"));
        } catch {
          return send(400, { error: "bad stage path" });
        }
        const path = safePath(decoded);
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
        this.pending.set(`${epoch}:${seq}`, { epoch, seq, entries });
        const reply = await this.apply({ kind: "commit", epoch, seq });
        if (this.pending.delete(`${epoch}:${seq}`)) {
          // Not applied (fenced, or an old sequence): its staged files can never be used.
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
        if (!(await inside(this.workspace, full))) return send(400, { error: "bad path" });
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
      void this.log("warden_error", String(err), "Warden error (details private)");
    }
  }

  /** Read-only page for anyone with the public link: what happened, no controls, no secrets. */
  async handlePublic(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://page");
    if (url.pathname === "/timeline.json") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ owner: this.state.owner, epoch: this.state.epoch, committedSeq: this.state.committedSeq, lastBeatAt: this.state.lastBeatAt, now: this.now(), timeline: this.publicTimeline() }));
      return;
    }
    if (url.pathname === "/progress.json") {
      const text = await readFile(join(this.workspace, "progress.json"), "utf8").catch(() => "null");
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(text);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(url.pathname === "/classic" ? renderClassicPage() : renderPage());
  }

  publicTimeline(): { at: number; kind: string; detail: string }[] {
    return this.timeline.slice(-80).map((e) => ({ at: e.at, kind: e.kind, detail: e.public ?? e.detail }));
  }

  listen(port: number, publicPort: number | null, host?: string): { api: Server; page: Server | null } {
    const api = createServer((req, res) => void this.handle(req, res)).listen(port, host);
    const page = publicPort === null ? null : createServer((req, res) => void this.handlePublic(req, res)).listen(publicPort, host);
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
