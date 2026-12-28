// Entry point on the Sprite: `node warden.js`. Settings come from the environment the installer writes.
import { Warden } from "./warden.js";
import { notifier, publisher } from "./outbox.js";

const home = process.env.DAIMA_HOME ?? "/home/sprite/daima";
const secret = process.env.DAIMA_SECRET ?? "";
if (secret.length < 24) {
  console.error("DAIMA_SECRET must be set (24+ characters)");
  process.exit(2);
}
const warden = new Warden({
  home,
  secret,
  config: { takeoverAfterMs: Number(process.env.DAIMA_TAKEOVER_MS ?? 45_000), maxRestarts: 3 },
  keepAwakeCommand: ["sprite-env", "keep-awake", "--for", "15m"],
  notify: notifier(process.env),
  publish: publisher(process.env, home),
});
await warden.load();
warden.listen(Number(process.env.PORT ?? 8080), Number(process.env.DAIMA_PAGE_PORT ?? 8081));
console.log("daima warden listening");
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => void warden.close().then(() => process.exit(0)));
