#!/usr/bin/env node
// daima: keep a long job going when your laptop loses power.
//   daima setup            make a Sprite for this folder and install the warden on it
//   daima run -- CMD...    run CMD here, watched; if the laptop goes quiet the Sprite carries on
//   daima status           who has the job and how far it got
//   daima pull             bring results (and checkpoints) back from the Sprite
//   daima take-back -- CMD take the job back from the Sprite and finish it here
//   daima helpers          copy the checkpoint helpers (daima_ckpt.py, daima-steps.sh) into this folder
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { download, LaptopAgent } from "./laptop/agent.js";
import { httpClient } from "./laptop/client.js";
import { spritesApi } from "./sprites.js";

interface Config {
  sprite: string;
  url: string;
  pageUrl: string | null;
  secret: string;
}

const CONFIG = join(process.cwd(), ".daima", "config.json");
const token = () => {
  const t = (process.env.SPRITES_TOKEN ?? process.env.SPRITE_TOKEN ?? "").trim();
  if (!t) throw new Error("Set SPRITES_TOKEN to your Sprites token first.");
  return t;
};
const load = async (): Promise<Config> => JSON.parse(await readFile(CONFIG, "utf8")) as Config;
const client = (c: Config) => httpClient(c.url, c.secret, token(), 15_000);

async function setup(): Promise<void> {
  const api = spritesApi(token());
  // The token knows its own organization; SPRITES_ORG is only a fallback.
  const org = await api.orgName().catch(() => (process.env.SPRITES_ORG ?? "").trim());
  if (!org) throw new Error("Could not tell which organization the token belongs to. Set SPRITES_ORG.");
  const sprite = (process.env.DAIMA_SPRITE ?? "").trim() || `daima-${basename(process.cwd()).toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 30)}`;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sprite)) throw new Error(`Bad Sprite name ${sprite}`);
  if (process.env.DAIMA_FRESH === "1") await api.deleteSprite(sprite);
  const secret = randomBytes(24).toString("base64url");
  // An existing Sprite is updated in place: same URL, same disk, nothing recreated.
  let existed = false;
  for (let i = 0; ; i++) {
    try {
      await api.createSprite(sprite);
      console.log(`Made Sprite ${sprite}`);
      break;
    } catch (e) {
      const msg = (e as Error).message;
      const exists = /exist|already|taken/i.test(msg) && !/delet/i.test(msg);
      if (exists && process.env.DAIMA_FRESH !== "1") {
        existed = true;
        console.log(`Updating Sprite ${sprite} in place`);
        break;
      }
      // A Sprite that is still being deleted can't be reused for a moment: retry until it is gone.
      if (i >= 30) throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  // Make sure the Sprite we write to is not one on its way out.
  for (let i = 0; i < 30; i++) {
    const s = (await api.getSprite(sprite).catch(() => ({}))) as { status?: string; deleted_at?: string | null };
    if (s.status && !/delet/i.test(s.status) && !s.deleted_at) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  const home = "/home/sprite/daima";
  await api.writeFile(sprite, `${home}/warden.js`, await readFile(new URL("./warden/main.js", import.meta.url)), "0644");
  // The judge demo: its laptop process and the job it runs.
  await api.writeFile(sprite, `${home}/demo-laptop.js`, await readFile(new URL("./demo-laptop.js", import.meta.url)), "0644");
  await api.writeFile(sprite, `${home}/demo/job/train.py`, await readFile(new URL("../examples/train/train.py", import.meta.url)), "0644");
  // The secret lives in a file only the sprite user can read, never in the service definition.
  const takeover = Number(process.env.DAIMA_TAKEOVER_MS ?? 45_000);
  const idle = 120_000;
  const hook = (process.env.DISCORD_WEBHOOK_URL ?? "").trim();
  const envFile = [`DAIMA_SECRET=${secret}`, `DAIMA_HOME=${home}`, "PORT=8080", `DAIMA_TAKEOVER_MS=${takeover}`, `DAIMA_IDLE_MS=${idle}`, ...(hook ? [`DISCORD_WEBHOOK_URL=${hook}`] : [])].join("\n") + "\n";
  await api.writeFile(sprite, `${home}/env`, envFile, "0600");
  const own = await api.exec(sprite, ["/bin/sh", "-c", `chown -R sprite:sprite ${home} && chmod 600 ${home}/env`], 60_000, "root");
  if (own.exitStatus !== 0) throw new Error(`Could not set up the Daima folder on the Sprite: ${own.stderr.slice(0, 200)}`);
  const node = await api.exec(sprite, ["/bin/sh", "-lc", "command -v node && command -v python3"], 60_000);
  if (node.exitStatus !== 0) throw new Error("The Sprite has no node or python3");
  const shell = `set -a; . ${home}/env; set +a; exec node ${home}/warden.js`;
  if (existed) {
    // Restart the warden so it loads the new code and secret.
    await api.putService(sprite, "http", 8080, shell, "stopped");
    await new Promise((r) => setTimeout(r, 2000));
  }
  await api.putService(sprite, "http", 8080, shell, "running");
  // After a power cut nothing talks to the Sprite: it must stay up past the takeover window, then nap.
  await api.update(sprite, { config: { idle_timeout_ms: idle } });
  await api.makeUrlPublic(sprite);
  const info = (await api.getSprite(sprite)) as { url?: string; services?: { http?: { public_url?: string } } };
  const base = info.url ?? info.services?.http?.public_url ?? `https://http--${sprite}--default--${org}.sprites.app`;
  const url = base.endsWith("/") ? base : `${base}/`;
  const config: Config = { sprite, url, pageUrl: url, secret };
  await mkdir(join(process.cwd(), ".daima"), { recursive: true });
  await writeFile(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 });
  // Ready only when the warden answers with the new secret (the old process would refuse it).
  for (let i = 0; i < 45; i++) {
    const ok = await fetch(new URL("status", url), { headers: { "x-daima-secret": secret }, signal: AbortSignal.timeout(10_000) }).then((r) => r.ok).catch(() => false);
    if (ok) {
      console.log(`Ready. Page: ${url}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("The warden did not answer with the new secret on the Sprite's URL after 90 seconds");
}

async function run(cmd: string[], resume: boolean, epoch?: number): Promise<void> {
  const c = await load();
  // DAIMA_PASS_ENV=TRAIN_STEPS,BATCH lists the settings the job needs on the Sprite too.
  const env = Object.fromEntries((process.env.DAIMA_PASS_ENV ?? "").split(",").map((k) => k.trim()).filter((k) => k && process.env[k] !== undefined).map((k) => [k, process.env[k]!]));
  const agent = new LaptopAgent({ workspace: process.cwd(), command: cmd, client: client(c), resume, env, ...(epoch === undefined ? {} : { epoch }), log: (l) => console.error(`daima: ${l}`) });
  const end = await agent.run();
  if (end.kind === "finished") {
    console.error(`daima: job finished here with code ${end.code}`);
    process.exit(end.code);
  }
  console.error(`daima: the Sprite has your job. Run "daima status" to follow it and "daima pull" for results.`);
}

async function main(): Promise<void> {
  const [verb, ...rest] = process.argv.slice(2);
  const dash = rest.indexOf("--");
  const cmd = dash >= 0 ? rest.slice(dash + 1) : rest;
  switch (verb) {
    case "setup":
      return setup();
    case "run":
      if (cmd.length === 0) throw new Error("usage: daima run -- COMMAND...");
      return run(cmd, process.env.DAIMA_RESUME === "1");
    case "status": {
      const s = await client(await load()).status();
      console.log(JSON.stringify(s, null, 2));
      return;
    }
    case "pull": {
      const got = await download(client(await load()), process.cwd());
      console.log(got.length ? `Brought back ${got.length} file(s): ${got.join(", ")}` : "Already up to date.");
      return;
    }
    case "take-back": {
      if (cmd.length === 0) throw new Error("usage: daima take-back -- COMMAND...");
      const c = await load();
      const s = await client(c).status();
      const back = await client(c).takeBack(s.state.epoch);
      await download(client(c), process.cwd());
      return run(cmd, true, back.epoch);
    }
    case "helpers": {
      for (const f of ["daima_ckpt.py", "daima-steps.sh"]) {
        await copyFile(new URL(`../helpers/${f}`, import.meta.url), join(process.cwd(), f));
        console.log(`Added ${f}`);
      }
      console.log("Python: import daima_ckpt. Shell: . ./daima-steps.sh. See the top of each file.");
      return;
    }
    default:
      console.log("daima setup | run -- CMD | status | pull | take-back -- CMD | helpers");
  }
}

main().catch((e: unknown) => {
  console.error(`daima: ${(e as Error).message}`);
  process.exit(1);
});
