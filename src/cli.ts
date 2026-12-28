#!/usr/bin/env node
// daima: keep a long job going when your laptop loses power.
//   daima setup            make a Sprite for this folder and install the warden on it
//   daima run -- CMD...    run CMD here, watched; if the laptop goes quiet the Sprite carries on
//   daima status           who has the job and how far it got
//   daima pull             bring results (and checkpoints) back from the Sprite
//   daima take-back -- CMD take the job back from the Sprite and finish it here
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
  const sprite = `daima-${basename(process.cwd()).toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 30)}`;
  const secret = randomBytes(24).toString("base64url");
  console.log(`Making Sprite ${sprite}…`);
  await api.createSprite(sprite).catch((e: Error) => {
    if (!/exist|409/i.test(e.message)) throw e;
  });
  const warden = await readFile(new URL("./warden/main.js", import.meta.url));
  await api.writeFile(sprite, "/home/sprite/daima/warden.js", warden, "0644");
  const node = await api.exec(sprite, ["/bin/sh", "-lc", "command -v node || (sudo apt-get update -qq && sudo apt-get install -y -qq nodejs >/dev/null && command -v node)"], 600_000);
  if (!node.stdout.trim()) throw new Error(`Could not find or install Node on the Sprite: ${node.stderr.slice(0, 300)}`);
  const env = `DAIMA_SECRET=${secret} DAIMA_HOME=/home/sprite/daima`;
  await api.putService(sprite, "daima", 8080, ["/bin/sh", "-lc", `${env} PORT=8080 DAIMA_PAGE_PORT=8081 exec node /home/sprite/daima/warden.js`]);
  // Idle timeout of a few minutes: long enough that a missed beat is noticed before the Sprite naps.
  await api.update(sprite, { config: { idle_timeout_ms: 5 * 60 * 1000 } }).catch(() => undefined);
  const info = await api.getSprite(sprite);
  console.log(`Sprite info keys: ${Object.keys(info).join(", ")}`);
  const url = `https://daima--${sprite}--default--${org}.sprites.app/`;
  const config: Config = { sprite, url, pageUrl: `https://page--${sprite}--default--${org}.sprites.app/`, secret };
  await mkdir(join(process.cwd(), ".daima"), { recursive: true });
  await writeFile(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 });
  console.log(`Ready. Sprite status: ${String(info.status ?? "unknown")}. Settings saved in .daima/config.json (keep it private).`);
}

async function run(cmd: string[], resume: boolean, epoch?: number): Promise<void> {
  const c = await load();
  const agent = new LaptopAgent({ workspace: process.cwd(), command: cmd, client: client(c), resume, ...(epoch === undefined ? {} : { epoch }), log: (l) => console.error(`daima: ${l}`) });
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
    default:
      console.log("daima setup | run -- CMD | status | pull | take-back -- CMD");
  }
}

main().catch((e: unknown) => {
  console.error(`daima: ${(e as Error).message}`);
  process.exit(1);
});
