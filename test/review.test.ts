// The adversarial review (docs/REVIEW.md) as tests: each case tries to break one promise.
import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, symlink, writeFile, stat, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { inside, jobEnv, publicCommand, Warden } from "../src/warden/warden.js";
import { scan, sha256 } from "../src/manifest.js";
import { FencedError, httpClient } from "../src/laptop/client.js";

const EXAMPLE = new URL("../examples/train", import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SECRET = "review-secret-0123456789abcdef";

async function warden(opts: { takeoverAfterMs?: number; home?: string } = {}) {
  const home = opts.home ?? (await mkdtemp(join(tmpdir(), "daima-review-")));
  const w = new Warden({ home, secret: SECRET, config: { takeoverAfterMs: opts.takeoverAfterMs ?? 60_000, maxRestarts: 0 }, tickMs: 50, keepAwakeCommand: null });
  await w.load();
  const { api } = w.listen(0, null);
  const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const raw = (method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-daima-secret": SECRET }) =>
    fetch(url + path, { method, headers: { ...headers, ...(body === undefined || Buffer.isBuffer(body) ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }) });
  const stop = async () => {
    await w.close();
    api.close();
  };
  return { w, home, url, raw, client: httpClient(url, SECRET, null), stop };
}

async function until(fn: () => Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error("timed out");
    await sleep(50);
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("review: half-written and tampered checkpoints", () => {
  it("refuses a commit whose staged file does not match its hash, and changes nothing", async () => {
    const { raw, client, w, stop } = await warden();
    try {
      await client.start(["true"]);
      await client.stage(1, 1, "ckpt.json", Buffer.from('{"step": 1'));
      const res = await raw("POST", "/commit", { epoch: 1, seq: 1, files: [{ path: "ckpt.json", sha256: sha256(Buffer.from('{"step": 1}')) }] });
      expect(res.status).toBe(422);
      expect((await client.status()).state.committedSeq).toBe(0);
      expect(await scan(w.workspace)).toEqual({});
    } finally {
      await stop();
    }
  });

  it("never ships a file that is still being written under a temp name", async () => {
    const dir = await mkdtemp(join(tmpdir(), "daima-scan-"));
    await writeFile(join(dir, "latest.json.tmp"), "{half");
    await writeFile(join(dir, "data.part"), "x");
    await writeFile(join(dir, "latest.json"), "{}");
    expect(Object.keys(await scan(dir))).toEqual(["latest.json"]);
  });

  it("finishes a commit that was half applied when the warden stopped", async () => {
    const home = await mkdtemp(join(tmpdir(), "daima-journal-"));
    const a = Buffer.from("A"), b = Buffer.from("B");
    await mkdir(join(home, "staging/1/3/sub"), { recursive: true });
    await mkdir(join(home, "workspace"), { recursive: true });
    await writeFile(join(home, "staging/1/3/a.txt"), a);
    await writeFile(join(home, "staging/1/3/sub/b.txt"), b);
    await writeFile(join(home, "commit-pending.json"), JSON.stringify({ epoch: 1, seq: 3, entries: [{ path: "a.txt", sha256: sha256(a) }, { path: "sub/b.txt", sha256: sha256(b) }] }));
    const { w, stop } = await warden({ home });
    try {
      expect(await readFile(join(w.workspace, "a.txt"), "utf8")).toBe("A");
      expect(await readFile(join(w.workspace, "sub/b.txt"), "utf8")).toBe("B");
      expect(await stat(join(home, "commit-pending.json")).catch(() => null)).toBeNull();
      expect(await stat(join(home, "staging/1/3")).catch(() => null)).toBeNull();
    } finally {
      await stop();
    }
  });
});

describe("review: stale laptop and laptop back mid-takeover", () => {
  it("fences every kind of request from the old epoch and frees its staged uploads", async () => {
    const { raw, client, home, stop } = await warden({ takeoverAfterMs: 300 });
    try {
      await client.start(["sleep", "30"]);
      await client.stage(1, 1, "x.txt", Buffer.from("x"));
      await until(async () => (await client.status()).state.owner === "sprite");
      // The laptop wakes up: nothing it says may count.
      await expect(client.beat(1)).rejects.toBeInstanceOf(FencedError);
      await expect(client.done(1, 0)).rejects.toBeInstanceOf(FencedError);
      await expect(client.takeBack(1)).rejects.toBeInstanceOf(FencedError);
      expect((await raw("PUT", "/stage/1/2/x.txt", Buffer.from("y"))).status).toBe(409);
      expect((await raw("POST", "/start", { command: ["true"] })).status).toBe(409);
      const s = (await client.status()).state;
      expect(s.owner).toBe("sprite");
      expect(s.epoch).toBe(2);
      expect(await stat(join(home, "staging/1")).catch(() => null)).toBeNull();
    } finally {
      await stop();
    }
  });
});

describe("review: double takeover", () => {
  it("kills a job left running by a crashed warden before starting its own copy", async () => {
    const home = await mkdtemp(join(tmpdir(), "daima-double-"));
    await cp(EXAMPLE, join(home, "seed"), { recursive: true });
    const first = await warden({ home, takeoverAfterMs: 200 });
    let second: Awaited<ReturnType<typeof warden>> | null = null;
    try {
      await first.client.start(["sleep", "60"]);
      // "running" can report before the pid file lands on disk, so wait for both.
      const pidNow = () => readFile(join(home, "job.pid"), "utf8").then(Number).catch(() => 0);
      await until(async () => (await first.client.status()).running && (await pidNow()) > 0);
      const oldPid = await pidNow();
      expect(alive(oldPid)).toBe(true);
      // Simulate the warden process dying hard: its job keeps running, it does nothing more.
      const child = (first.w as unknown as { child: { removeAllListeners(e: string): void } | null }).child;
      child?.removeAllListeners("exit");
      (first.w as unknown as { child: null }).child = null;
      await first.stop();
      expect(alive(oldPid)).toBe(true);

      second = await warden({ home, takeoverAfterMs: 200 });
      await until(async () => !alive(oldPid));
      await until(async () => { const p = await pidNow(); return p > 0 && p !== oldPid; });
      const s = await second.client.status();
      expect(s.state.owner).toBe("sprite");
      expect(s.running).toBe(true);
      const newPid = await pidNow();
      expect(newPid).not.toBe(oldPid);
    } finally {
      await second?.stop();
    }
  });
});

describe("review: secrets", () => {
  it("never hands the warden secret or any Daima setting to the job", () => {
    const env = jobEnv({ PATH: "/bin", DAIMA_SECRET: "s", DAIMA_HOME: "/h", OTHER: "o" }, { TRAIN_STEPS: "5" }, { DAIMA_RESUME: "1" });
    expect(env).toEqual({ PATH: "/bin", OTHER: "o", TRAIN_STEPS: "5", DAIMA_RESUME: "1" });
  });

  it("shows only the program and script name on the public page, never other arguments", async () => {
    expect(publicCommand(["/usr/bin/python3", "train.py", "--api-key", "sk-live-123"])).toBe("python3 train.py …");
    expect(publicCommand(["curl", "-H", "Authorization: Bearer x"])).toBe("curl …");
    const { raw, client, stop } = await warden({ takeoverAfterMs: 200 });
    try {
      await client.start(["sh", "-c", "sleep 30 # token=sk-live-123"]);
      await until(async () => (await client.status()).state.owner === "sprite");
      const pub = await (await raw("GET", "/timeline.json", undefined, {})).text();
      expect(pub).not.toContain("sk-live-123");
      expect(pub).toContain("Watching sh …");
      const priv = JSON.stringify(await client.status());
      expect(priv).toContain("sk-live-123");
      expect((await raw("GET", "/status", undefined, {})).status).toBe(401);
      expect((await raw("GET", "/log", undefined, { "x-daima-secret": "wrong" })).status).toBe(401);
    } finally {
      await stop();
    }
  });
});

describe("review: paths", () => {
  it("rejects traversal, absolute and badly encoded stage paths", async () => {
    const { raw, client, stop } = await warden();
    try {
      await client.start(["true"]);
      for (const p of ["/stage/1/1/..%2F..%2Fenv", "/stage/1/1/%2Fetc%2Fpasswd", "/stage/1/1/a%2F..%2F..%2Fb", "/stage/1/1/%E0%A4%A", "/stage/1/1/"]) {
        expect([p, (await raw("PUT", p, Buffer.from("x"))).status]).toEqual([p, 400]);
      }
      expect((await raw("GET", "/file?path=../env")).status).toBe(400);
      expect((await raw("GET", "/file?path=/etc/passwd")).status).toBe(400);
    } finally {
      await stop();
    }
  });

  it("will not write or read through a symlink that points out of the workspace", async () => {
    const { client, w, home, raw, stop } = await warden();
    try {
      await client.start(["true"]);
      const outside = join(home, "outside");
      await mkdir(outside, { recursive: true });
      await writeFile(join(outside, "secret.txt"), "private");
      await symlink(outside, join(w.workspace, "evil"));
      await client.stage(1, 1, "evil/planted.txt", Buffer.from("x"));
      await client.stage(1, 1, "evil/newdir/x.txt", Buffer.from("x"));
      await client.commit(1, 1, [{ path: "evil/planted.txt", sha256: sha256(Buffer.from("x")) }, { path: "evil/newdir/x.txt", sha256: sha256(Buffer.from("x")) }]);
      expect(await stat(join(outside, "newdir")).catch(() => null)).toBeNull();
      expect(await stat(join(outside, "planted.txt")).catch(() => null)).toBeNull();
      expect((await raw("GET", "/file?path=evil/secret.txt")).status).toBe(400);
      expect(await inside(w.workspace, join(w.workspace, "ok/new/file"))).toBe(true);
      expect(await inside(w.workspace, join(w.workspace, "evil/x"))).toBe(false);
    } finally {
      await stop();
    }
  });
});
