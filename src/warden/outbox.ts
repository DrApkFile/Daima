// Where the warden tells you things: a Discord webhook if you set one, and the results folder.
// Box upload goes through the Sprites Box connector (added once the connector is linked).
import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { boxGateway, uploadResultsToBox } from "./box.js";

export function notifier(env: NodeJS.ProcessEnv): (message: string) => Promise<void> {
  const hook = env.DISCORD_WEBHOOK_URL;
  return async (message) => {
    if (!hook || !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(hook)) return;
    const res = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: `Daima: ${message}`.slice(0, 1900) }) });
    if (!res.ok) throw new Error(`Discord answered ${res.status}`);
  };
}

export function publisher(_env: NodeJS.ProcessEnv, home: string): (resultsDir: string) => Promise<string | null> {
  return async (resultsDir) => {
    const dest = join(home, "outbox", new Date().toISOString().replace(/[:.]/g, "-"));
    await mkdir(dest, { recursive: true });
    await cp(resultsDir, dest, { recursive: true });
    const gw = await boxGateway();
    if (!gw) return dest;
    return uploadResultsToBox(gw, resultsDir, new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"));
  };
}
