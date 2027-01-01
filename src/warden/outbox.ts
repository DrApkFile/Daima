// Where the warden tells you things: a Discord webhook if you set one, and the results folder.
// Box upload goes through the Sprites Box connector (added once the connector is linked).
import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { boxStatus, uploadResultsToBox } from "./box.js";

export function notifier(env: NodeJS.ProcessEnv): (message: string) => Promise<void> {
  const hook = env.DISCORD_WEBHOOK_URL;
  return async (message) => {
    if (!hook || !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(hook)) return;
    const res = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: `Daima: ${message}`.slice(0, 1900) }) });
    if (!res.ok) throw new Error(`Discord answered ${res.status}`);
  };
}

/** Copies results to the outbox on the Sprite, then to Box if this Sprite may use it. Says which, and why not. */
export function publisher(_env: NodeJS.ProcessEnv, home: string, f: typeof fetch = fetch, listUrl?: string, boxRoot = "Daima"): (resultsDir: string) => Promise<string | null> {
  return async (resultsDir) => {
    const stamp = new Date().toISOString();
    const dest = join(home, "outbox", stamp.replace(/[:.]/g, "-"));
    await mkdir(dest, { recursive: true });
    await cp(resultsDir, dest, { recursive: true });
    const kept = `Results saved on the Sprite in outbox/${stamp.replace(/[:.]/g, "-")}`;
    const box = await boxStatus(f, listUrl);
    if (!box.ok) return `${kept}. Not sent to Box: ${box.reason}.`;
    try {
      const where = await uploadResultsToBox(box.gateway, resultsDir, stamp.slice(0, 16).replace(/[:T]/g, "-"), f, boxRoot);
      return `${kept} and uploaded to ${where}`;
    } catch (err) {
      return `${kept}. Box upload failed: ${String((err as Error).message).slice(0, 120)}.`;
    }
  };
}
