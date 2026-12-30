// The judge demo's laptop: a separate process running Daima's real LaptopAgent and the real job,
// talking HTTP to the demo's own warden. The demo kills this whole process group to pull the plug.
import { LaptopAgent } from "./laptop/agent.js";
import { httpClient } from "./laptop/client.js";

const url = process.env.DAIMA_DEMO_URL ?? "";
const secret = process.env.DAIMA_DEMO_SECRET ?? "";
const dir = process.env.DAIMA_DEMO_DIR ?? process.cwd();
// The job must not inherit the demo warden's secret.
delete process.env.DAIMA_DEMO_SECRET;
delete process.env.DAIMA_DEMO_URL;
if (!url || !secret) {
  console.error("demo laptop: DAIMA_DEMO_URL and DAIMA_DEMO_SECRET are required");
  process.exit(2);
}
const env = Object.fromEntries(["TRAIN_STEPS", "TRAIN_SLEEP", "TRAIN_CKPT_EVERY"].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])));
const agent = new LaptopAgent({
  workspace: dir,
  command: [process.env.DAIMA_DEMO_PYTHON ?? "python3", "train.py"],
  client: httpClient(url, secret, null, 5000),
  beatMs: Number(process.env.DAIMA_DEMO_BEAT_MS ?? 1000),
  syncMs: Number(process.env.DAIMA_DEMO_SYNC_MS ?? 1500),
  env,
  log: (l) => console.log(`laptop: ${l}`),
});
const end = await agent.run();
console.log(`laptop: ${JSON.stringify(end)}`);
process.exit(end.kind === "finished" ? end.code : 0);
