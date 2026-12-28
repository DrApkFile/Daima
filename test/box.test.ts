import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boxGateway, uploadResultsToBox } from "../src/warden/box.js";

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
    expect(calls.map((c) => c.url)).toEqual(["http://g/box/2.0/folders", "http://g/box/2.0/folders", "http://g/box/2.0/files/content", "http://g/box/2.0/files/content"]);
    expect(calls.every((c) => c.auth === null)).toBe(true);
  });
});
