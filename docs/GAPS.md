# Gap list against the winners' bar

Written 2026-12-30 before the fixes, then updated with each item's status. The bar comes from studying past winners: one mechanism proven live, a 30-second judge path a judge can press with no account, real numbers with run manifests, CI running the real thing, a fresh adversarial review, an honest README.

| # | Gap | Bar item | Status |
|---|---|---|---|
| a | Judges can only read about one past handover; they cannot trigger one. Need a live "Pull the plug" button on the public page. | 30-second judge path | **Done.** Live at the Sprite URL: Start → Pull the plug → takeover in ~8 s → "Same answer as an uninterrupted run ✓" in ~40 s. Real `LaptopAgent` + `Warden` code, laptop is a separate process on the same Sprite (stated on the page). Limits: one at a time, 10 s cool-down, 40/day, 150 s timeout. Verified live twice (CI smoke and a browser run, both identical). `test/demo.test.ts` (6 tests). |
| b | Only our demo script resumes. Ordinary jobs need a small checkpoint helper (Python + shell) with two real examples. | One mechanism, usable | **Done.** `helpers/daima_ckpt.py` (atomic state + item ledger), `helpers/daima-steps.sh` (step / each), `daima helpers`; examples `batch-score` and `shell-pipeline`, each cut off with SIGKILL and resumed to identical output; batch job also moved through a real warden handover. `test/helpers.test.ts` (5 tests). |
| c | One live handover, no distribution. Need ≥ 5 live handovers with takeover p50/p95, identical-result rate, Sprite seconds, and a run manifest. | Real numbers | **Done.** `runs/live-2026-12-30.json`: 5/5 identical; last beat → takeover median 46.2 s, slowest 46.8 s (45 s grace); ≤ 200 of 1,200 steps redone; 42.9 s median Sprite job time; manifest with commit and file hashes. |
| d | Box upload never run live. Blocked on the owner's access grant; code must fail gracefully and say why. | Partner prize | **Graceful path done, live upload still blocked on the owner.** Every live run recorded the gateway's answer: "the Box connector is linked but this Sprite may not use it yet (no access policy configured — connection denies all sprites by default)". Results stay in the outbox. Needs the owner to grant the Sprite access in Fly's dashboard, then one rerun. |
| e | No fresh adversarial review (double takeover, stale laptop, half-written checkpoint, laptop back mid-takeover, secret leakage, path traversal). | Fresh review | **Done.** `docs/REVIEW.md`: 16 findings, 3 High (double takeover after warden crash, takeover during a commit, crash mid-apply) all fixed; `test/review.test.ts` (9 tests). |
| f | README does not open with "Try it in 30 seconds", has no numbers table from files. | Honest README | **Done.** Opens with the 30-second path, then the Lagos scene with the ThisDay source, numbers table copied from the run file, trust section, limits. |
| g | CI runs unit and local end-to-end tests; the real-Sprite run is manual (probe). | CI running the real thing | **Partly, on purpose.** CI runs 66 tests on every push, including real handovers on a local stand-in. Real-Sprite runs stay manual (`task=runs`, `task=deploy`) to protect the free credit. |

## Still open, needs the owner
- Box access for the Sprite (Fly dashboard, Connectors, Box): unlocks gap d and the Box prize story.
- Free credit ends around Jan 4, during judging; the live page may stop then (the run file and README numbers stay).
- The repo is private: judges need to be able to read it at submission.
- Voice take for the video, the X post tagging Fly, and the submission form.
