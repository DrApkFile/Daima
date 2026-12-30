// The checkpoint helpers make ordinary jobs movable. Each example is cut off hard (SIGKILL, like a power
// cut), resumed, and must end with exactly the files an uninterrupted run makes; then the batch job is
// moved through a real warden handover.
import { describe, expect, it } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Warden } from "../src/warden/warden.js";
import { LaptopAgent } from "../src/laptop/agent.js";
import { httpClient } from "../src/laptop/client.js";

const root = new URL("..", import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lines = (path: string) => readFile(path, "utf8").then((t) => t.split("\n").filter(Boolean).length).catch(() => 0);

async function copyOf(example: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `daima-${example}-`));
  await cp(join(root, "examples", example), dir, { recursive: true });
  return dir;
}

function runToEnd(dir: string, cmd: string[], env: Record<string, string>): string {
  return execFileSync(cmd[0]!, cmd.slice(1), { cwd: dir, env: { ...process.env, ...env } }).toString();
}

/** Starts the job, waits until `ready` says enough work is saved, then kills its whole process group. */
async function cutOff(dir: string, cmd: string[], env: Record<string, string>, ready: () => Promise<boolean>): Promise<void> {
  const child = spawn(cmd[0]!, cmd.slice(1), { cwd: dir, env: { ...process.env, ...env }, detached: true, stdio: "ignore" });
  const exited = new Promise((r) => child.once("exit", r));
  const until = Date.now() + 20_000;
  while (!(await ready())) {
    if (Date.now() > until) throw new Error("job never got far enough");
    await sleep(20);
  }
  process.kill(-child.pid!, "SIGKILL");
  await exited;
}

describe("helpers stay in step with the examples", () => {
  it("ships the same helper files the examples use", async () => {
    expect(await readFile(join(root, "examples/batch-score/daima_ckpt.py"), "utf8")).toBe(await readFile(join(root, "helpers/daima_ckpt.py"), "utf8"));
    expect(await readFile(join(root, "examples/shell-pipeline/daima-steps.sh"), "utf8")).toBe(await readFile(join(root, "helpers/daima-steps.sh"), "utf8"));
  });
});

describe("daima_ckpt.py (batch-score example)", () => {
  const env = { BATCH_ITEMS: "300", BATCH_SLEEP: "0.004", DAIMA_RESUME: "0" };
  it("resumes after a hard cut and ends with exactly the uninterrupted results", async () => {
    const ref = await copyOf("batch-score");
    runToEnd(ref, ["python3", "score.py"], { ...env, BATCH_SLEEP: "0" });
    const dir = await copyOf("batch-score");
    await cutOff(dir, ["python3", "score.py"], env, async () => (await lines(join(dir, "ckpt/scores.jsonl"))) >= 60);
    const before = await lines(join(dir, "ckpt/scores.jsonl"));
    expect(before).toBeLessThan(300);
    const out = runToEnd(dir, ["python3", "score.py"], { ...env, BATCH_SLEEP: "0", DAIMA_RESUME: "1" });
    expect(out).toMatch(new RegExp(`(${before}|${before - 1}) of 300 already scored`));
    expect(await readFile(join(dir, "results/scores.json"), "utf8")).toBe(await readFile(join(ref, "results/scores.json"), "utf8"));
    expect(await readFile(join(dir, "results/summary.txt"), "utf8")).toBe(await readFile(join(ref, "results/summary.txt"), "utf8"));
  }, 40_000);

  it("drops a half-written last line and starts fresh when not resuming", () => {
    const script = `
import os, sys, tempfile
sys.path.insert(0, ${JSON.stringify(join(root, "helpers"))})
import daima_ckpt as dc
d = tempfile.mkdtemp(); p = os.path.join(d, "l.jsonl")
os.environ["DAIMA_RESUME"] = "1"
it = dc.Items(p); it.mark("a", 1); it.close()
open(p, "ab").write(b'{"k":"b","r"')
it = dc.Items(p); print(sorted(it.results().items()), open(p, "rb").read().count(b"\\n")); it.close()
ck = dc.Checkpoint(os.path.join(d, "s.json")); ck.save({"step": 5}); print(ck.load({"step": 0}), ck.resumed)
os.environ["DAIMA_RESUME"] = "0"
print(dc.Items(p).results(), dc.Checkpoint(os.path.join(d, "s.json")).load({"step": 0}))
`;
    const out = execFileSync("python3", ["-c", script]).toString().trim().split("\n");
    expect(out).toEqual(["[('a', 1)] 1", "{'step': 5} True", "{} {'step': 0}"]);
  });
});

describe("daima-steps.sh (shell-pipeline example)", () => {
  const env = { PIPELINE_ITEMS: "80", PIPELINE_ROUNDS: "3", PIPELINE_SLEEP: "0.03", DAIMA_RESUME: "0" };
  it("skips finished steps, resumes mid-list, and ends with exactly the uninterrupted report", async () => {
    const ref = await copyOf("shell-pipeline");
    runToEnd(ref, ["sh", "run.sh"], { ...env, PIPELINE_SLEEP: "0" });
    const dir = await copyOf("shell-pipeline");
    await cutOff(dir, ["sh", "run.sh"], env, async () => (await lines(join(dir, "steps.done/fingerprint.out"))) >= 20);
    const out = runToEnd(dir, ["sh", "run.sh"], { ...env, PIPELINE_SLEEP: "0", DAIMA_RESUME: "1" });
    expect(out).toMatch(/step make-list: already done, skipping/);
    const resumedAt = Number(/each fingerprint: (\d+) item\(s\) already done/.exec(out)?.[1]);
    expect(resumedAt).toBeGreaterThanOrEqual(19);
    expect(resumedAt).toBeLessThan(80);
    expect(await readFile(join(dir, "results/report.txt"), "utf8")).toBe(await readFile(join(ref, "results/report.txt"), "utf8"));
    expect(await readFile(join(dir, "results/fingerprints.tsv"), "utf8")).toBe(await readFile(join(ref, "results/fingerprints.tsv"), "utf8"));
  }, 60_000);
});

describe("an ordinary job moved by Daima", () => {
  it("finishes the batch job on the Sprite after the laptop is cut off, with identical results", async () => {
    const ref = await copyOf("batch-score");
    runToEnd(ref, ["python3", "score.py"], { BATCH_ITEMS: "300", BATCH_SLEEP: "0", DAIMA_RESUME: "0" });
    const home = await mkdtemp(join(tmpdir(), "daima-sprite-"));
    const laptop = await copyOf("batch-score");
    const warden = new Warden({ home, secret: "helpers-secret", config: { takeoverAfterMs: 800, maxRestarts: 1 }, tickMs: 100, keepAwakeCommand: null });
    await warden.load();
    const { api } = warden.listen(0, null);
    const client = httpClient(`http://127.0.0.1:${(api.address() as AddressInfo).port}`, "helpers-secret", null);
    try {
      const agent = new LaptopAgent({ workspace: laptop, command: ["python3", "score.py"], client, beatMs: 150, syncMs: 250, env: { BATCH_ITEMS: "300", BATCH_SLEEP: "0.01" } });
      void agent.run();
      const until = Date.now() + 20_000;
      while (!((await client.status()).state.committedSeq >= 3 && (await lines(join(laptop, "ckpt/scores.jsonl"))) >= 60)) {
        if (Date.now() > until) throw new Error("laptop never got going");
        await sleep(50);
      }
      agent.pullThePlug();
      while ((await client.status()).state.owner !== "done") {
        if (Date.now() > until + 30_000) throw new Error("Sprite never finished");
        await sleep(100);
      }
      expect(await readFile(join(warden.workspace, "results/scores.json"), "utf8")).toBe(await readFile(join(ref, "results/scores.json"), "utf8"));
      // The Sprite carried on from the laptop's ledger rather than starting again.
      expect(await readFile(join(home, "job.log"), "utf8")).toMatch(/\[sprite\] [1-9]\d* of 300 already scored/);
    } finally {
      await warden.close();
      api.close();
    }
  }, 60_000);
});
