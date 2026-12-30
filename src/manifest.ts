// What's in a workspace, and what changed since the last upload. Pure apart from reading files.
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export interface FileEntry {
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}
export type Manifest = Readonly<Record<string, FileEntry>>;

const SKIP = new Set([".git", "node_modules", "__pycache__", ".venv", ".daima"]);
export const MAX_FILE_BYTES = 90 * 1024 * 1024;
/** Files still being written (temp names used by atomic saves) are never shipped half-done. */
export const IN_PROGRESS = /(\.tmp|\.part|\.daima-tmp|~)$/;

/** Relative, forward-slash, no "..": the only paths that cross the wire. */
export function safePath(p: string): string | null {
  if (typeof p !== "string" || p.length === 0 || p.length > 512) return null;
  const norm = p.replace(/\\/g, "/");
  if (norm.startsWith("/") || norm.split("/").some((part) => part === ".." || part === "" || part === ".")) return null;
  if (/[\0\r\n]/.test(norm)) return null;
  return norm;
}

export async function scan(root: string): Promise<Manifest> {
  const out: Record<string, FileEntry> = {};
  async function walk(dir: string): Promise<void> {
    for (const ent of await readdir(dir, { withFileTypes: true })) {
      if (SKIP.has(ent.name)) continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) await walk(full);
      else if (ent.isFile() && !IN_PROGRESS.test(ent.name)) {
        const st = await stat(full);
        if (st.size > MAX_FILE_BYTES) continue;
        const rel = relative(root, full).split(sep).join("/");
        const buf = await readFile(full);
        out[rel] = { path: rel, sha256: createHash("sha256").update(buf).digest("hex"), size: st.size };
      }
    }
  }
  await walk(root);
  return out;
}

/** Files that are new or different in `now` compared with `before`. Deleted files are left alone on purpose. */
export function changed(before: Manifest, now: Manifest): FileEntry[] {
  return Object.values(now).filter((f) => before[f.path]?.sha256 !== f.sha256).sort((a, b) => a.path.localeCompare(b.path));
}

export function sha256(buf: Buffer | Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}
