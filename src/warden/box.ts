// Puts finished results in the user's Box folder through the Sprites Box connector, so they can open
// them from a phone while the laptop is dead. The Sprite never holds a Box token: the connector
// gateway adds it. Docs: inside a Sprites 2 Sprite, GET http://sprite.internal/v1/gateway/list.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

interface GatewayList {
  connections?: { provider?: string; gateway_base_url?: string; usage_snippet?: string }[];
}

export async function boxGateway(fetchImpl: typeof fetch = fetch, listUrl = "http://sprite.internal/v1/gateway/list"): Promise<string | null> {
  const res = await fetchImpl(listUrl).catch(() => null);
  if (!res?.ok) return null;
  const list = (await res.json()) as GatewayList;
  const box = list.connections?.find((c) => (c.provider ?? "").toLowerCase() === "box" && typeof c.gateway_base_url === "string");
  return box?.gateway_base_url?.replace(/\/$/, "") ?? null;
}

/** Makes (or finds) a folder named `name` at the root of the user's Box, returns its id. */
async function ensureFolder(gw: string, name: string, f: typeof fetch): Promise<string> {
  const made = await f(`${gw}/2.0/folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, parent: { id: "0" } }) });
  if (made.ok) return ((await made.json()) as { id: string }).id;
  if (made.status === 409) {
    const body = (await made.json()) as { context_info?: { conflicts?: { id?: string }[] } };
    const id = body.context_info?.conflicts?.[0]?.id;
    if (id) return id;
  }
  throw new Error(`Box folder ${name}: ${made.status}`);
}

/** Uploads every file in `dir` (top level) into Box under Daima/<runName>. Returns the folder path. */
export async function uploadResultsToBox(gw: string, dir: string, runName: string, f: typeof fetch = fetch): Promise<string> {
  const root = await ensureFolder(gw, "Daima", f);
  const sub = await f(`${gw}/2.0/folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: runName, parent: { id: root } }) });
  if (!sub.ok) throw new Error(`Box run folder: ${sub.status}`);
  const folderId = ((await sub.json()) as { id: string }).id;
  for (const name of await readdir(dir)) {
    const form = new FormData();
    form.append("attributes", JSON.stringify({ name, parent: { id: folderId } }));
    form.append("file", new Blob([await readFile(join(dir, name))]), name);
    const up = await f(`${gw}/2.0/files/content`, { method: "POST", body: form });
    if (!up.ok) throw new Error(`Box upload ${name}: ${up.status}`);
  }
  return `Box: Daima/${runName}`;
}
