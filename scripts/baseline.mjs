// Compares Daima's five recorded power cuts with two plain baselines, from the same run file:
//   no Daima: the job dies with the laptop and starts again from step 0 when the light comes back;
//   cloud copy only: checkpoints are copied off the laptop, but nobody resumes until the light comes back.
// Writes runs/baseline-2026-12-30.json. Usage: node scripts/baseline.mjs runs/live-2026-12-30.json
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2] ?? "runs/live-2026-12-30.json";
const live = JSON.parse(readFileSync(file, "utf8"));
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const runs = live.runs.map((r) => ({
  run: r.run,
  cutAtStep: r.stepAtCut,
  daima: { finishedDuringOutage: r.finalOwner === "done" && r.identical, stepsRedone: r.stepsRedone, secondsFromCutToFinished: Math.round(r.silenceMs / 1000 + r.spriteSeconds) },
  noDaima: { finishedDuringOutage: false, stepsRedone: r.stepAtCut },
  cloudCopyOnly: { finishedDuringOutage: false, stepsRedone: r.stepsRedone },
}));
const summary = {
  runs: runs.length,
  finishedDuringOutage: { daima: runs.filter((r) => r.daima.finishedDuringOutage).length, noDaima: 0, cloudCopyOnly: 0 },
  medianStepsRedone: { daima: med(runs.map((r) => r.daima.stepsRedone)), noDaima: med(runs.map((r) => r.noDaima.stepsRedone)), cloudCopyOnly: med(runs.map((r) => r.cloudCopyOnly.stepsRedone)) },
  medianSecondsFromCutToFinished: { daima: med(runs.map((r) => r.daima.secondsFromCutToFinished)), noDaima: "after the light returns", cloudCopyOnly: "after the light returns" },
};
writeFileSync("runs/baseline-2026-12-30.json", JSON.stringify({ from: file, summary, runs }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));
