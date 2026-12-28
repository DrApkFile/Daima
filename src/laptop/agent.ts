// Runs the job on the laptop, sends heartbeats, and keeps the Sprite's copy of the workspace current.
// If the warden says the Sprite owns the job now, the laptop stops its copy at once: never two runners.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { changed, scan, sha256, type FileEntry, type Manifest } from "../manifest.js";
import { FencedError, type WardenClient } from "./client.js";

export interface AgentOptions {
  readonly workspace: string;
  readonly command: readonly string[];
  readonly client: WardenClient;
  readonly beatMs?: number;
  readonly syncMs?: number;
  readonly resume?: boolean;
  readonly epoch?: number;
  readonly log?: (line: string) => void;
  /** Settings to run the job with, here and on the Sprite. */
  readonly env?: Readonly<Record<string, string>>;
}

export type AgentEnd =
  | { readonly kind: "finished"; readonly code: number }
  | { readonly kind: "fenced"; readonly epoch: number; readonly owner: string };

export class LaptopAgent {
  private epoch = 0;
  private seq = 0;
  private uploaded: Manifest = {};
  private child: ChildProcess | null = null;
  private timers: NodeJS.Timeout[] = [];
  private syncing: Promise<void> | null = null;
  private ended = false;
  private resolveEnd: ((e: AgentEnd) => void) | null = null;
  private readonly log: (line: string) => void;

  constructor(private readonly o: AgentOptions) {
    this.log = o.log ?? (() => undefined);
  }

  /** Starts watching and runs the job. Resolves when it finishes on the laptop or the Sprite takes it. */
  async run(): Promise<AgentEnd> {
    if (this.o.epoch === undefined) {
      const r = await this.o.client.start(this.o.command, this.o.env);
      this.epoch = r.epoch;
    } else {
      this.epoch = this.o.epoch;
    }
    this.log(`watching as epoch ${this.epoch}`);
    // Ship the code and any existing checkpoint before the job starts, so a power cut in the first
    // seconds still leaves the Sprite something to run.
    await this.sync();
    const ended = new Promise<AgentEnd>((r) => (this.resolveEnd = r));
    this.child = spawn(this.o.command[0]!, this.o.command.slice(1), {
      cwd: this.o.workspace,
      env: { ...process.env, ...(this.o.env ?? {}), DAIMA_RESUME: this.o.resume ? "1" : "0", DAIMA_WHERE: "laptop", DAIMA_WORKSPACE: this.o.workspace },
      stdio: ["ignore", "inherit", "inherit"],
    });
    this.child.on("exit", (code) => void this.finished(code ?? 1));
    this.timers.push(setInterval(() => void this.beat(), this.o.beatMs ?? 5000));
    this.timers.push(setInterval(() => void this.sync(), this.o.syncMs ?? 10_000));
    return ended;
  }

  private async beat(): Promise<void> {
    try {
      await this.o.client.beat(this.epoch);
    } catch (e) {
      if (e instanceof FencedError) return this.fenced(e);
      this.log(`heartbeat failed: ${String((e as Error).message)}`); // network blip: keep running, the warden decides
    }
  }

  /** Uploads what changed since the last commit, then commits it as one checkpoint. */
  sync(): Promise<void> {
    if (this.syncing) return this.syncing;
    this.syncing = (async () => {
      try {
        const now = await scan(this.o.workspace);
        const todo = changed(this.uploaded, now);
        if (todo.length === 0) return;
        const seq = this.seq + 1;
        // Hash the exact bytes we send: the job may rewrite a file between the scan and the upload.
        const sent: FileEntry[] = [];
        for (const f of todo) {
          const buf = await readFile(join(this.o.workspace, f.path));
          await this.o.client.stage(this.epoch, seq, f.path, buf);
          sent.push({ path: f.path, sha256: sha256(buf), size: buf.length });
        }
        await this.o.client.commit(this.epoch, seq, sent.map((f) => ({ path: f.path, sha256: f.sha256 })));
        this.seq = seq;
        this.uploaded = { ...this.uploaded, ...Object.fromEntries(sent.map((f) => [f.path, f])) };
        this.log(`checkpoint ${seq}: ${todo.length} file(s) saved on the Sprite`);
      } catch (e) {
        if (e instanceof FencedError) return this.fenced(e);
        this.log(`sync failed: ${String((e as Error).message)}`);
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }

  private async finished(code: number): Promise<void> {
    if (this.ended) return;
    this.stopTimers();
    await this.sync();
    try {
      await this.o.client.done(this.epoch, code);
    } catch (e) {
      if (e instanceof FencedError) return this.fenced(e);
    }
    this.end({ kind: "finished", code });
  }

  private fenced(e: FencedError): void {
    if (this.ended) return;
    this.log(`the Sprite has the job now (epoch ${e.reply.epoch}); stopping the laptop's copy`);
    this.stopTimers();
    this.child?.kill("SIGKILL");
    this.end({ kind: "fenced", epoch: e.reply.epoch, owner: "owner" in e.reply ? e.reply.owner : "unknown" });
  }

  private end(e: AgentEnd): void {
    this.ended = true;
    this.resolveEnd?.(e);
  }

  private stopTimers(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  /** Simulates the light going: the job and the heartbeats stop dead, nothing is tidied up. */
  pullThePlug(): void {
    this.ended = true;
    this.stopTimers();
    this.child?.kill("SIGKILL");
  }
}

/** Copies the Sprite's workspace back to the laptop (results, or everything for a take-back). */
export async function download(client: WardenClient, into: string, only?: (path: string) => boolean): Promise<string[]> {
  const remote = await client.manifest();
  const local = await scan(into).catch(() => ({}) as Manifest);
  const got: string[] = [];
  for (const f of changed(local, remote)) {
    if (only && !only(f.path)) continue;
    const dest = join(into, f.path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, await client.file(f.path));
    got.push(f.path);
  }
  return got;
}
