// Puts finished results in the user's Box folder through the Sprites Box connector, so they can open
// them from a phone while the laptop is dead. The Sprite never holds a Box token: the connector
// gateway adds it. Docs: inside a Sprites 2 Sprite, GET http://sprite.internal/v1/gateway/list.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

interface GatewayList {
  connections?: { provider?: string; gateway_base_url?: string; usage_snippet?: string }[];
  restricted?: { provider?: string; access_reason?: string }[];
}

export type BoxStatus = { readonly ok: true; readonly gateway: string } | { readonly ok: false; readonly reason: string };

const isBox = (p?: string) => (p ?? "").toLowerCase() === "box";

/** Whether this Sprite may use Box right now, and if not, why, in words the timeline can show. */
export async function boxStatus(fetchImpl: typeof fetch = fetch, listUrl = "http://sprite.internal/v1/gateway/list"): Promise<BoxStatus> {
  const res = await fetchImpl(listUrl).catch(() => null);
  if (!res) return { ok: false, reason: "the Sprites connector gateway did not answer (not on a Sprite?)" };
  if (!res.ok) return { ok: false, reason: `the Sprites connector gateway answered ${res.status}` };
  const list = (await res.json().catch(() => ({}))) as GatewayList;
  const box = list.connections?.find((c) => isBox(c.provider) && typeof c.gateway_base_url === "string");
  if (box?.gateway_base_url) return { ok: true, gateway: box.gateway_base_url.replace(/\/$/, "") };
  const restricted = list.restricted?.find((c) => isBox(c.provider));
  if (restricted) return { ok: false, reason: `the Box connector is linked but this Sprite may not use it yet (${(restricted.access_reason ?? "restricted").slice(0, 120)})` };
  return { ok: false, reason: "no Box connector is linked to this Sprite" };
}

export async function boxGateway(fetchImpl: typeof fetch = fetch, listUrl = "http://sprite.internal/v1/gateway/list"): Promise<string | null> {
  const s = await boxStatus(fetchImpl, listUrl);
  return s.ok ? s.gateway : null;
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

/** Uploads every file in `dir` (top level) into Box under <rootName>/<runName> (Daima by default). Returns the folder path. */
export async function uploadResultsToBox(gw: string, dir: string, runName: string, f: typeof fetch = fetch, rootName = "Daima"): Promise<string> {
  const root = await ensureFolder(gw, rootName, f);
  const sub = await f(`${gw}/2.0/folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: runName, parent: { id: root } }) });
  if (!sub.ok) throw new Error(`Box run folder: ${sub.status}`);
  const folderId = ((await sub.json()) as { id: string }).id;
  for (const name of await readdir(dir)) {
    const form = new FormData();
    form.append("attributes", JSON.stringify({ name, parent: { id: folderId } }));
    form.append("file", new Blob([await readFile(join(dir, name))]), name);
    // The connector sends uploads to Box's upload host under /upload (its own usage note shows this path).
    const up = await f(`${gw}/upload/files/content`, { method: "POST", body: form });
    if (!up.ok) throw new Error(`Box upload ${name}: ${up.status} ${(await up.text().catch(() => "")).slice(0, 160)}`);
  }
  return `Box: ${rootName}/${runName}`;
}
