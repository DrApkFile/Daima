import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changed, safePath, scan } from "../src/manifest.js";

describe("safePath only lets plain relative paths through", () => {
  it.each(["a.txt", "ckpt/step-10.json", "results/out.csv"])("accepts %s", (p) => expect(safePath(p)).toBe(p));
  it.each(["/etc/passwd", "../x", "a/../../b", "a//b", "./a", "", "a\nb", "a\0b"])("rejects %j", (p) => expect(safePath(p)).toBeNull());
  it("turns backslashes into slashes", () => expect(safePath("a\\b.txt")).toBe("a/b.txt"));
});

describe("scan and changed find what to upload", () => {
  it("lists files with hashes, skips .git and node_modules, and reports only changes", async () => {
    const root = await mkdtemp(join(tmpdir(), "daima-"));
    await mkdir(join(root, "ckpt"));
    await mkdir(join(root, ".git"));
    await writeFile(join(root, "train.py"), "print(1)");
    await writeFile(join(root, "ckpt", "latest.json"), "{\"step\":1}");
    await writeFile(join(root, ".git", "HEAD"), "x");
    const first = await scan(root);
    expect(Object.keys(first).sort()).toEqual(["ckpt/latest.json", "train.py"]);
    expect(changed({}, first)).toHaveLength(2);
    await writeFile(join(root, "ckpt", "latest.json"), "{\"step\":2}");
    const second = await scan(root);
    expect(changed(first, second).map((f) => f.path)).toEqual(["ckpt/latest.json"]);
    expect(changed(second, second)).toEqual([]);
  });
});

import { cleanEnv } from "../src/warden/warden.js";
describe("cleanEnv only carries plain job settings to the Sprite", () => {
  it("accepts upper-case names with string values", () => expect(cleanEnv({ TRAIN_STEPS: "10" })).toEqual({ TRAIN_STEPS: "10" }));
  it.each([{ DAIMA_SECRET: "x" }, { LD_PRELOAD: "x" }, { PATH: "/tmp" }, { lower: "x" }, { A: 1 }, ["A"]])("rejects %j", (e) => expect(cleanEnv(e)).toBeNull());
});
