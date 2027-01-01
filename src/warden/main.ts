// Entry point on the Sprite: `node warden.js`. Settings come from the environment the installer writes.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Warden } from "./warden.js";
import { JudgeDemo } from "./demo.js";
import { notifier, publisher } from "./outbox.js";

const home = process.env.DAIMA_HOME ?? "/home/sprite/daima";
const secret = process.env.DAIMA_SECRET ?? "";
if (secret.length < 24) {
  console.error("DAIMA_SECRET must be set (24+ characters)");
  process.exit(2);
}
const takeoverAfterMs = Number(process.env.DAIMA_TAKEOVER_MS ?? 45_000);
const idleMs = Number(process.env.DAIMA_IDLE_MS ?? 120_000);
// After a power cut nothing talks to the Sprite, so it must still be awake when the window ends.
if (takeoverAfterMs + 15_000 > idleMs) console.error(`warning: takeover window ${takeoverAfterMs} ms is too close to the Sprite's idle timeout ${idleMs} ms`);

// Short leases renewed every minute: once the job ends the Sprite can nap within three minutes.
const keepAwake = ["sprite-env", "keep-awake", "--for", "3m"];

// The judge's "Pull the plug" demo, if its files were installed next to the warden.
const here = dirname(process.argv[1] ?? join(home, "warden.js"));
const jobDir = join(home, "demo", "job");
const laptopScript = join(here, "demo-laptop.js");
const demo = existsSync(join(jobDir, "train.py")) && existsSync(laptopScript)
  ? new JudgeDemo({ home: join(home, "demo", "state"), jobDir, laptopCommand: [process.execPath, laptopScript], keepAwakeCommand: ["sprite-env", "keep-awake", "--for", "1m"], publish: publisher(process.env, join(home, "demo", "state"), fetch, undefined, "Daima demo runs") })
  : null;
await demo?.init();

const warden = new Warden({
  home,
  secret,
  config: { takeoverAfterMs, maxRestarts: 3 },
  keepAwakeCommand: keepAwake,
  keepAwakeRenewMs: 60_000,
  notify: notifier(process.env),
  publish: publisher(process.env, home),
  demo,
});
await warden.load();
warden.listen(Number(process.env.PORT ?? 8080), null);
console.log(`daima warden listening${demo ? " (judge demo on)" : ""}`);
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => void Promise.all([warden.close(), demo?.close()]).then(() => process.exit(0)));
