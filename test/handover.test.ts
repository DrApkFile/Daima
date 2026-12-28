// The proof Daima rests on: a job interrupted on the laptop and finished on the "Sprite" ends with
// exactly the same result as the same job left alone. Runs the real warden and agent on this machine.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Warden } from "../src/warden/warden.js";
import { LaptopAgent, download } from "../src/laptop/agent.js";
import { httpClient, FencedError } from "../src/laptop/client.js";

const EXAMPLE = new URL("../examples/train", import.meta.url).pathname;
const env = { TRAIN_STEPS: "400", TRAIN_SLEEP: "0.01", TRAIN_CKPT_EVERY: "20" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(fn: () => Promise<T | null>, ms: number): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error("timed out");
    await sleep(100);
  }
}

async function setup() {
  Object.assign(process.env, env);
  const home = await mkdtemp(join(tmpdir(), "daima-sprite-"));
  const laptopDir = await mkdtemp(join(tmpdir(), "daima-laptop-"));
  await cp(EXAMPLE, laptopDir, { recursive: true });
  const published: string[] = [];
  const warden = new Warden({ home, secret: "s3cret", config: { takeoverAfterMs: 1200, maxRestarts: 1 }, tickMs: 100, keepAwakeCommand: null, publish: async (d) => (published.push(d), d) });
  await warden.load();
  const { api } = warden.listen(0, null);
  const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  return { warden, api, client: httpClient(url, "s3cret", null), laptopDir, published, url };
}

function reference(): string {
  const dir = execFileSync("mktemp", ["-d"]).toString().trim();
  execFileSync("cp", ["-r", `${EXAMPLE}/.`, dir]);
  execFileSync("python3", ["train.py"], { cwd: dir, env: { ...process.env, ...env, TRAIN_SLEEP: "0" } });
  return execFileSync("cat", [join(dir, "results/model.json")]).toString();
}

describe("handover", () => {
  it("finishes on the Sprite with exactly the result of an uninterrupted run", async () => {
    const { warden, api, client, laptopDir, published } = await setup();
    try {
      const agent = new LaptopAgent({ workspace: laptopDir, command: ["python3", "train.py"], client, beatMs: 200, syncMs: 300 });
      void agent.run();
      // Let the laptop get about a third of the way, with a few checkpoints saved on the Sprite.
      await waitFor(async () => {
        const p = await readFile(join(laptopDir, "progress.json"), "utf8").then(JSON.parse).catch(() => null);
        return p && p.step >= 140 && (await client.status()).state.committedSeq >= 3 ? true : null;
      }, 20_000);
      agent.pullThePlug();
      const pluggedAt = Date.now();

      const taken = await waitFor(async () => ((await client.status()).state.owner === "sprite" ? Date.now() : null), 10_000);
      expect(taken - pluggedAt).toBeGreaterThanOrEqual(1000);
      await waitFor(async () => ((await client.status()).state.owner === "done" ? true : null), 30_000);

      const onSprite = await readFile(join(warden.workspace, "results/model.json"), "utf8");
      expect(onSprite).toBe(reference());
      const summary = await readFile(join(warden.workspace, "results/summary.txt"), "utf8");
      expect(summary).toMatch(/Ran on: laptop, sprite/);
      expect(published).toHaveLength(1);

      // The laptop comes back and pulls the results down.
      const got = await download(client, laptopDir, (p) => p.startsWith("results/"));
      expect(got.sort()).toEqual(["results/model.json", "results/summary.txt"]);
      expect(await readFile(join(laptopDir, "results/model.json"), "utf8")).toBe(onSprite);
    } finally {
      await warden.close();
      api.close();
    }
  }, 60_000);

  it("fences a laptop that wakes up after the takeover, so its old checkpoint can't overwrite newer work", async () => {
    const { warden, api, client, laptopDir } = await setup();
    try {
      process.env.TRAIN_SLEEP = "0.03";
      const agent = new LaptopAgent({ workspace: laptopDir, command: ["python3", "train.py"], client, beatMs: 200, syncMs: 300 });
      void agent.run();
      await waitFor(async () => ((await client.status()).state.committedSeq >= 2 ? true : null), 20_000);
      agent.pullThePlug();
      await waitFor(async () => ((await client.status()).state.owner === "sprite" ? true : null), 10_000);
      // The old laptop's heartbeat and checkpoint both bounce.
      await expect(client.beat(1)).rejects.toBeInstanceOf(FencedError);
      await expect(client.commit(1, 999, [])).rejects.toBeInstanceOf(FencedError);
      await expect(client.stage(1, 999, "ckpt/latest.json", Buffer.from("{}"))).rejects.toBeInstanceOf(FencedError);
      expect((await client.status()).state.committedSeq).toBeLessThan(999);
    } finally {
      process.env.TRAIN_SLEEP = env.TRAIN_SLEEP;
      await warden.close();
      api.close();
    }
  }, 60_000);

  it("lets the laptop take the job back mid-run and finish it, with the same result", async () => {
    const { warden, api, client, laptopDir } = await setup();
    try {
      process.env.TRAIN_SLEEP = "0.02";
      const agent = new LaptopAgent({ workspace: laptopDir, command: ["python3", "train.py"], client, beatMs: 200, syncMs: 300 });
      void agent.run();
      await waitFor(async () => ((await client.status()).state.committedSeq >= 2 ? true : null), 20_000);
      agent.pullThePlug();
      const epoch = await waitFor(async () => {
        const s = (await client.status()).state;
        return s.owner === "sprite" ? s.epoch : null;
      }, 10_000);
      await sleep(800); // the Sprite makes some progress
      const back = await client.takeBack(epoch);
      expect((await client.status()).state.owner).toBe("laptop");
      await download(client, laptopDir); // newest checkpoint comes home
      const again = new LaptopAgent({ workspace: laptopDir, command: ["python3", "train.py"], client, beatMs: 200, syncMs: 300, resume: true, epoch: back.epoch });
      const end = await again.run();
      expect(end).toEqual({ kind: "finished", code: 0 });
      expect(await readFile(join(laptopDir, "results/model.json"), "utf8")).toBe(reference());
      expect((await client.status()).state.owner).toBe("done");
    } finally {
      process.env.TRAIN_SLEEP = env.TRAIN_SLEEP;
      await warden.close();
      api.close();
    }
  }, 60_000);
});
