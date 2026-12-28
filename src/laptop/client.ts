// Talks to the warden. On a real Sprite the URL is private, so every request also carries the Sprites token.
import type { Reply } from "../lease.js";
import type { Manifest } from "../manifest.js";

export interface WardenClient {
  start(command: readonly string[], env?: Readonly<Record<string, string>>): Promise<Reply>;
  beat(epoch: number): Promise<Reply>;
  stage(epoch: number, seq: number, path: string, body: Buffer): Promise<void>;
  commit(epoch: number, seq: number, files: readonly { path: string; sha256: string }[]): Promise<Reply>;
  done(epoch: number, code: number): Promise<Reply>;
  takeBack(epoch: number): Promise<Reply>;
  status(): Promise<{ state: { owner: string; epoch: number; committedSeq: number }; running: boolean }>;
  manifest(): Promise<Manifest>;
  file(path: string): Promise<Buffer>;
}

export class FencedError extends Error {
  constructor(readonly reply: Reply) {
    super(`fenced: the job now belongs to ${"owner" in reply ? reply.owner : "someone else"} at epoch ${reply.epoch}`);
  }
}

export function httpClient(baseUrl: string, secret: string, spritesToken: string | null, timeoutMs = 10_000): WardenClient {
  const headers = (extra: Record<string, string> = {}) => ({
    "x-daima-secret": secret,
    // The Sprite URL is public (the warden checks its own secret), so the Sprites token stays on the laptop.
    ...(spritesToken && process.env.DAIMA_PRIVATE_URL === "1" ? { Authorization: `Bearer ${spritesToken}` } : {}),
    ...extra,
  });
  async function req(method: string, path: string, body?: unknown, raw?: Buffer): Promise<Response> {
    const res = await fetch(new URL(path, baseUrl), {
      method,
      headers: headers(raw ? { "content-type": "application/octet-stream" } : body === undefined ? {} : { "content-type": "application/json" }),
      ...(raw ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res;
  }
  async function reply(res: Response): Promise<Reply> {
    const json = (await res.json()) as Reply & { error?: string };
    if (res.status === 409 || json.kind === "fenced") throw new FencedError(json);
    if (!res.ok) throw new Error(json.error ?? `warden answered ${res.status}`);
    return json;
  }
  return {
    start: async (command, env) => reply(await req("POST", "/start", { command, env: env ?? {} })),
    beat: async (epoch) => reply(await req("POST", "/beat", { epoch })),
    stage: async (epoch, seq, path, body) => {
      const res = await req("PUT", `/stage/${epoch}/${seq}/${path.split("/").map(encodeURIComponent).join("/")}`, undefined, body);
      if (res.status === 409) throw new FencedError((await res.json()) as Reply);
      if (!res.ok) throw new Error(`stage ${path} failed: ${res.status}`);
    },
    commit: async (epoch, seq, files) => reply(await req("POST", "/commit", { epoch, seq, files })),
    done: async (epoch, code) => reply(await req("POST", "/done", { epoch, code })),
    takeBack: async (epoch) => reply(await req("POST", "/take-back", { epoch })),
    status: async () => (await req("GET", "/status")).json() as never,
    manifest: async () => (await req("GET", "/manifest")).json() as Promise<Manifest>,
    file: async (path) => {
      const res = await req("GET", `/file?path=${encodeURIComponent(path)}`, undefined);
      if (!res.ok) throw new Error(`download ${path} failed: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
  };
}
