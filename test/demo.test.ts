// The judge's button: a real handover each time, and limits that keep a public button cheap.
import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { JudgeDemo, percentile, type RunRecord } from "../src/warden/demo.js";
import { Warden } from "../src/warden/warden.js";

const root = new URL("..", import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(() => {
  execFileSync("npm", ["run", "build"], { cwd: root, stdio: "ignore" });
});

async function demo(o: Partial<ConstructorParameters<typeof JudgeDemo>[0]> = {}) {
  const d = new JudgeDemo({
    home: await mkdtemp(join(tmpdir(), "daima-demo-")),
    jobDir: join(root, "examples/train"),
    laptopCommand: [process.execPath, join(root, "dist/demo-laptop.js")],
    job: { steps: 160, sleep: 0.03, every: 10 },
    takeoverAfterMs: 800,
    autoPlugMs: 60_000,
    runTimeoutMs: 60_000,
    cooldownMs: 0,
    ...o,
  });
  await d.init();
  return d;
}

type State = { phase: string; run: RunRecord | null; laptop: { progress: { step: number } | null }; sprite: { committedSeq?: number } };
const state = async (d: JudgeDemo) => (await d.state()) as unknown as State;

async function until(d: JudgeDemo, ok: (s: State) => boolean, ms = 30_000): Promise<State> {
  const end = Date.now() + ms;
  for (;;) {
    const s = await state(d);
    if (ok(s)) return s;
    if (Date.now() > end) throw new Error(`timed out in phase ${s.phase}`);
    await sleep(50);
  }
}

describe("judge demo", () => {
  it("pull the plug: the Sprite takes over from the last checkpoint and ends with the uninterrupted answer", async () => {
    const d = await demo();
    expect((await d.start()).status).toBe(200);
    await until(d, (s) => (s.laptop.progress?.step ?? 0) >= 50 && (s.sprite.committedSeq ?? 0) >= 3);
    expect((await d.plug("judge")).status).toBe(200);
    const s = await until(d, (x) => x.phase === "done" || x.phase === "failed" || x.phase === "timeout");
    const r = s.run!;
    expect(s.phase).toBe("done");
    expect(r.outcome).toBe("handover");
    expect(r.cutBy).toBe("judge");
    expect(r.identical).toBe(true);
    expect(r.sha256).toBe(r.referenceSha256);
    // The grace period runs from the last heartbeat, which can come a little before the cut.
    expect(r.silenceMs!).toBeGreaterThanOrEqual(800);
    expect(r.silenceMs!).toBeLessThan(3000);
    expect(r.takeoverDelayMs!).toBeGreaterThan(0);
    expect(r.takeoverDelayMs!).toBeLessThanOrEqual(r.silenceMs!);
    expect(r.resumedFromStep!).toBeGreaterThan(0);
    expect(r.stepsRedone!).toBeLessThanOrEqual(20); // at most about one checkpoint interval plus one sync
    const sum = (await d.summary()) as { handovers: number; identical: number };
    expect(sum).toMatchObject({ handovers: 1, identical: 1 });
  }, 60_000);

  it("sends a finished run's results on (to Box on the live page) and shows where they went", async () => {
    const sent: string[] = [];
    // A slow upload, like Box over the network: the page must still show where the results went.
    const d = await demo({ publish: async (dir) => { sent.push(dir); await sleep(2500); return "Results saved on the Sprite and uploaded to Box: Daima demo runs/test"; } });
    expect((await d.start()).status).toBe(200);
    await until(d, (s) => (s.sprite.committedSeq ?? 0) >= 2);
    expect((await d.plug("judge")).status).toBe(200);
    const s = await until(d, (x) => x.phase === "done" || x.phase === "failed" || x.phase === "timeout");
    expect(s.phase).toBe("done");
    expect(sent).toHaveLength(1);
    const timeline = ((await d.state()) as unknown as { timeline: { detail: string }[] }).timeline.map((e) => e.detail);
    expect(timeline.some((t) => t.includes("uploaded to Box: Daima demo runs/test"))).toBe(true);
  }, 60_000);

  it("allows one run at a time, refuses a plug with no laptop, and pulls the plug itself if nobody does", async () => {
    const d = await demo({ autoPlugMs: 1500 });
    expect((await d.plug("judge")).status).toBe(409);
    // Two presses at the same moment: exactly one run starts.
    const both = await Promise.all([d.start(), d.start()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await d.start()).status).toBe(409);
    const s = await until(d, (x) => x.phase === "done" || x.phase === "failed" || x.phase === "timeout");
    expect(s.run).toMatchObject({ outcome: "handover", cutBy: "auto", identical: true });
  }, 60_000);

  it("enforces the cool-down and the daily cap", async () => {
    const d = await demo({ autoPlugMs: 800, cooldownMs: 60_000, dailyCap: 5 });
    expect((await d.start()).status).toBe(200);
    await until(d, (x) => x.phase === "done");
    const again = await d.start();
    expect(again.status).toBe(429);
    expect(again.body.retryAfterMs).toBeGreaterThan(0);

    const capped = await demo({ autoPlugMs: 800, dailyCap: 1 });
    expect((await capped.start()).status).toBe(200);
    await until(capped, (x) => x.phase === "done");
    expect((await capped.start()).status).toBe(429);
  }, 60_000);

  it("kills a run left over by a crashed warden, and only processes in its own run folder", async () => {
    const first = await demo({ job: { steps: 100_000, sleep: 0.05, every: 50 } });
    expect((await first.start()).status).toBe(200);
    await until(first, (x) => (x.laptop.progress?.step ?? 0) > 0);
    const home = (first as unknown as { cfg: { home: string } }).cfg.home;
    const laptopPid = (first as unknown as { laptop: { pid: number } }).laptop.pid;
    const bystander = (await import("node:child_process")).spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    // Point the record at an unrelated process too: it must survive.
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(home, "run", "sprite", "job.pid"), String(bystander.pid));
    // The warden "crashes": a new demo object starts on the same folder.
    (first as unknown as { timers: NodeJS.Timeout[] }).timers.forEach((t) => clearTimeout(t));
    const second = new JudgeDemo({ home, jobDir: join(root, "examples/train"), laptopCommand: [process.execPath, join(root, "dist/demo-laptop.js")] });
    await second.init();
    await sleep(200);
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    expect(alive(laptopPid)).toBe(false);
    expect(alive(bystander.pid!)).toBe(true);
    process.kill(-bystander.pid!, "SIGKILL");
    await (first as unknown as { inner: { close(): Promise<void> } | null }).inner?.close();
  }, 30_000);

  it("gives up after the run timeout and kills everything it started", async () => {
    const d = await demo({ runTimeoutMs: 1500, job: { steps: 100_000, sleep: 0.05, every: 50 } });
    expect((await d.start()).status).toBe(200);
    const s = await until(d, (x) => x.phase === "timeout", 10_000);
    expect(s.run?.outcome).toBe("timeout");
    expect((await d.summary()) as { runs: number }).toMatchObject({ runs: 1 });
  }, 20_000);

  it("is reachable on the warden's public routes with no secret", async () => {
    const d = await demo();
    const home = await mkdtemp(join(tmpdir(), "daima-w-"));
    const w = new Warden({ home, secret: "x".repeat(24), config: { takeoverAfterMs: 60_000, maxRestarts: 0 }, keepAwakeCommand: null, demo: d });
    await w.load();
    const { api } = w.listen(0, null);
    try {
      const base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
      const st = await fetch(`${base}/try/state.json`);
      expect(st.status).toBe(200);
      expect(((await st.json()) as { phase: string }).phase).toBe("idle");
      expect((await fetch(`${base}/try/plug`, { method: "POST" })).status).toBe(409);
      expect((await fetch(`${base}/runs.json`)).status).toBe(200);
      expect((await fetch(`${base}/status`)).status).toBe(401);
      // The page and the previous look both serve the same demo controls and lists.
      for (const path of ["/", "/classic"]) {
        const html = await (await fetch(`${base}${path}`)).text();
        for (const id of ["lap", "spr", "go", "plug", "verdict", "vHead", "stats", "tl", "real"]) expect(html).toContain(`id="${id}"`);
      }
    } finally {
      await w.close();
      api.close();
    }
  });

  it("computes nearest-rank percentiles", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([3, 1, 2, 4, 5], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });
});
