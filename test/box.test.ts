import { describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boxGateway, uploadResultsToBox } from "../src/warden/box.js";
import { publisher } from "../src/warden/outbox.js";

describe("Box results", () => {
  it("finds the Box connector's gateway and ignores other connectors", async () => {
    const f = (async () => new Response(JSON.stringify({ connections: [{ provider: "github", gateway_base_url: "http://g/gh" }, { provider: "box", gateway_base_url: "http://g/box/" }] }))) as typeof fetch;
    expect(await boxGateway(f)).toBe("http://g/box");
  });
  it("returns null when Box isn't connected or the gateway is down", async () => {
    expect(await boxGateway((async () => new Response(JSON.stringify({ connections: [] }))) as typeof fetch)).toBeNull();
    expect(await boxGateway((async () => { throw new Error("down"); }) as typeof fetch)).toBeNull();
  });
  it("reuses the existing Daima folder, makes a run folder and uploads each result file with no token", async () => {
    const dir = await mkdtemp(join(tmpdir(), "res-"));
    await writeFile(join(dir, "model.json"), "{}");
    await writeFile(join(dir, "summary.txt"), "ok");
    const calls: { url: string; auth: string | null }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
      const body = init?.body;
      if (String(url).endsWith("/2.0/folders")) {
        const name = JSON.parse(String(body)).name;
        if (name === "Daima") return new Response(JSON.stringify({ context_info: { conflicts: [{ id: "111" }] } }), { status: 409 });
        return new Response(JSON.stringify({ id: "222" }), { status: 201 });
      }
      return new Response("{}", { status: 201 });
    }) as typeof fetch;
    expect(await uploadResultsToBox("http://g/box", dir, "run-1", f)).toBe("Box: Daima/run-1");
    expect(calls.map((c) => c.url)).toEqual(["http://g/box/2.0/folders", "http://g/box/2.0/folders", "http://g/box/upload/files/content", "http://g/box/upload/files/content"]);
    expect(calls.every((c) => c.auth === null)).toBe(true);
  });
});

describe("publishing results", () => {
  async function results() {
    const home = await mkdtemp(join(tmpdir(), "home-"));
    const dir = await mkdtemp(join(tmpdir(), "res-"));
    await writeFile(join(dir, "model.json"), "{}");
    return { home, dir };
  }
  it("keeps results in the outbox and says plainly that Box access is not granted yet", async () => {
    const { home, dir } = await results();
    const f = (async () => new Response(JSON.stringify({ connections: [], restricted: [{ provider: "box", access_reason: "no access policy configured" }] }))) as typeof fetch;
    const said = await publisher({}, home, f)(dir);
    expect(said).toMatch(/^Results saved on the Sprite in outbox\//);
    expect(said).toMatch(/Not sent to Box: the Box connector is linked but this Sprite may not use it yet \(no access policy configured\)/);
    const [stamp] = await readdir(join(home, "outbox"));
    expect(await readFile(join(home, "outbox", stamp!, "model.json"), "utf8")).toBe("{}");
  });
  it("says when no Box connector is linked, and when the gateway is unreachable", async () => {
    const { home, dir } = await results();
    expect(await publisher({}, home, (async () => new Response(JSON.stringify({ connections: [] }))) as typeof fetch)(dir)).toMatch(/no Box connector is linked/);
    expect(await publisher({}, home, (async () => { throw new Error("x"); }) as typeof fetch)(dir)).toMatch(/gateway did not answer/);
  });
  it("reports a failed upload without losing the outbox copy", async () => {
    const { home, dir } = await results();
    const f = (async (url: string) => (String(url).includes("gateway/list") ? new Response(JSON.stringify({ connections: [{ provider: "box", gateway_base_url: "http://g/box" }] })) : new Response("no", { status: 403 }))) as typeof fetch;
    const said = await publisher({}, home, f, "http://sprite.internal/v1/gateway/list")(dir);
    expect(said).toMatch(/Box upload failed: Box folder Daima: 403/);
    expect(await readdir(join(home, "outbox"))).toHaveLength(1);
  });
});
