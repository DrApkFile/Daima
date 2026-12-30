// Live proof on real Fly.io Sprites: this CI runner plays the laptop, a real Sprite plays the stand-in.
// 1) set up the Sprite and warden, 2) start the training job here, 3) cut the job and heartbeats dead,
// 4) watch the Sprite take over and finish, 5) check the result equals an uninterrupted run.
// Prints a timeline; never prints the token or the warden secret.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], ...opts }).toString();
const t0 = Date.now();
const log = (m) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

const work = process.env.WORK || "/tmp/daima-live";
sh("rm", ["-rf", work]);
sh("cp", ["-r", "examples/train", work]);
const env = { ...process.env, TRAIN_STEPS: "1500", TRAIN_SLEEP: "0.05", TRAIN_CKPT_EVERY: "50", DAIMA_SPRITE: "daima-daima-live", DAIMA_PASS_ENV: "TRAIN_STEPS,TRAIN_SLEEP,TRAIN_CKPT_EVERY" };
const cli = `${process.cwd()}/dist/cli.js`;

log("setting up the Sprite");
console.log(sh("node", [cli, "setup"], { cwd: work, env }));
log("starting the job on the 'laptop' (this runner)");
const laptop = spawnSync("bash", ["-c", `node ${cli} run -- python3 train.py & echo $! > daima.pid; sleep 45; kill -9 $(cat daima.pid); pkill -9 -f train.py || true`], { cwd: work, env, stdio: "inherit" });
log(`power cut: laptop job and heartbeats killed (${laptop.status})`);
const status = () => JSON.parse(sh("node", [cli, "status"], { cwd: work, env }));
let s;
for (let i = 0; i < 120; i++) {
  s = status();
  if (s.state.owner === "sprite" || s.state.owner === "done") break;
  await new Promise((r) => setTimeout(r, 2000));
}
log(`Sprite owner now: ${s.state.owner}, epoch ${s.state.epoch}, from checkpoint ${s.state.committedSeq}`);
for (let i = 0; i < 300 && s.state.owner !== "done" && s.state.owner !== "failed"; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  s = status();
}
log(`final owner: ${s.state.owner}`);
for (const e of s.timeline) console.log(`  ${new Date(e.at).toISOString()} ${e.kind}: ${e.detail}`);
sh("node", [cli, "pull"], { cwd: work, env });
const moved = readFileSync(`${work}/results/model.json`, "utf8");
const ref = "/tmp/daima-ref";
sh("rm", ["-rf", ref]);
sh("cp", ["-r", "examples/train", ref]);
sh("python3", ["train.py"], { cwd: ref, env: { ...env, TRAIN_SLEEP: "0" } });
const refText = readFileSync(`${ref}/results/model.json`, "utf8");
const same = refText === moved;
const a = JSON.parse(refText).weights, b = JSON.parse(moved).weights;
log(`largest weight difference: ${Math.max(...a.map((x, i) => Math.abs(x - b[i])))}`);
log(`result identical to an uninterrupted run: ${same}`);
console.log(readFileSync(`${work}/results/summary.txt`, "utf8"));
if (!same || s.state.owner !== "done") process.exit(1);
