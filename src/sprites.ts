// The few Sprites 2 API calls Daima makes from the laptop. https://api.sprites.dev/v1, version 2026-12-01.
export const SPRITES_API = "https://api.sprites.dev/v1";

export class SpritesError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface SpritesApi {
  createSprite(name: string): Promise<void>;
  getSprite(name: string): Promise<{ url?: string; status?: string } & Record<string, unknown>>;
  writeFile(name: string, path: string, body: Buffer | string, mode?: string): Promise<void>;
  exec(name: string, argv: readonly string[], timeoutMs?: number, user?: string): Promise<{ exitStatus: number | null; stdout: string; stderr: string }>;
  putService(name: string, service: string, port: number, shell: string, desiredState?: "running" | "stopped"): Promise<void>;
  deleteSprite(name: string): Promise<void>;
  makeUrlPublic(name: string): Promise<void>;
  checkpoint(name: string): Promise<void>;
  update(name: string, body: unknown): Promise<void>;
  /** The organization the token belongs to, as the API names it (used in Sprite URLs). */
  orgName(): Promise<string>;
}

export function spritesApi(token: string, fetchImpl: typeof fetch = fetch): SpritesApi {
  const bare = token.trim();
  const auth = { Authorization: `Bearer ${bare}`, "Sprites-Api-Version": "2026-12-01" };
  async function call(method: string, path: string, body?: unknown, raw?: Buffer | string): Promise<Response> {
    const res = await fetchImpl(SPRITES_API + path, {
      method,
      headers: { ...auth, ...(raw !== undefined ? { "Content-Type": "application/octet-stream" } : body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new SpritesError(res.status, `${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res;
  }
  /** Streamed endpoints answer 200 and may still carry an error line: read to the end and check. */
  async function stream(res: Response): Promise<Record<string, unknown>[]> {
    const lines = (await res.text()).split("\n").filter(Boolean).map((l) => {
      try {
        return JSON.parse(l) as Record<string, unknown>;
      } catch {
        return { type: "text", text: l };
      }
    });
    const err = lines.find((l) => l.type === "error") as { error?: { code?: string; message?: string } } | undefined;
    if (err) throw new SpritesError(200, `${err.error?.code ?? "error"}: ${err.error?.message ?? ""}`);
    return lines;
  }
  return {
    createSprite: async (name) => void (await stream(await call("POST", "/sprites", { name }))),
    getSprite: async (name) => (await call("GET", `/sprites/${encodeURIComponent(name)}`)).json() as never,
    writeFile: async (name, path, body, mode) => {
      const q = new URLSearchParams({ path, ...(mode ? { mode } : {}) });
      await call("PUT", `/sprites/${encodeURIComponent(name)}/fs/write?${q}`, undefined, body);
    },
    exec: async (name, argv, timeoutMs = 120_000, user) => {
      const lines = await stream(await call("POST", `/sprites/${encodeURIComponent(name)}/exec`, { argv, timeout_ms: timeoutMs, stream: false, ...(user ? { user } : {}) }));
      const last = (lines.reverse().find((l) => l.type === "exec" || "exit_status" in l) ?? {}) as { exit_status?: number; stdout?: string; stderr?: string };
      return { exitStatus: last.exit_status ?? null, stdout: last.stdout ?? "", stderr: last.stderr ?? "" };
    },
    putService: async (name, service, port, shell, desiredState = "running") =>
      void (await call("PUT", `/sprites/${encodeURIComponent(name)}/services/${encodeURIComponent(service)}`, { endpoint: { port, protocol: "http" }, process: { shell }, restart: "always", desired_state: desiredState })),
    deleteSprite: async (name) => {
      const res = await fetchImpl(`${SPRITES_API}/sprites/${encodeURIComponent(name)}`, { method: "DELETE", headers: auth });
      if (!res.ok && res.status !== 404) throw new SpritesError(res.status, `delete ${name}: ${res.status}`);
    },
    makeUrlPublic: async (name) => void (await call("PUT", `/sprites/${encodeURIComponent(name)}`, { url_settings: { auth: "public" } })),
    checkpoint: async (name) => void (await stream(await call("POST", `/sprites/${encodeURIComponent(name)}/checkpoint`, {}))),
    update: async (name, body) => void (await call("PUT", `/sprites/${encodeURIComponent(name)}`, body)),
    orgName: async () => {
      const list = (await (await call("GET", "/sprites")).json()) as { name?: string; org?: { name?: string } };
      const n = list.org?.name ?? list.name;
      if (!n) throw new SpritesError(200, "the Sprites API did not say which organization this token belongs to");
      return n;
    },
  };
}
