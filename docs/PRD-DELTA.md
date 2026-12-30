# PRD delta

Changes after the PRD freeze (2026-12-30). Each line: what changed, why.

1. **Idle timeout is 120 s, not 5 minutes** (PRD §5.4 F11, §7.3). Cuts awake time per visit; still well above the 45 s window.
2. **Keep-awake lease is 3 minutes renewed every minute** (PRD §5.3 step 4 said 15 minutes renewed every 10). The Sprite can sleep sooner after a job ends.
3. **Demo laptop heartbeat and sync scale with the demo window** (beat = min(1 s, window/5), sync = min(1.5 s, window/3)). A beat interval longer than the window caused false takeovers in tests.
4. **`/runs.json` reports judge-run takeover delay and silence** (PRD §7.1 listed only the delay). Silence (last beat → takeover) is on one clock and is the cleaner number.
5. **Live runs record three delay measures** (see DECISIONS 27) instead of one.
6. **The page also shows the recorded remote-laptop handovers**, baked in at build time from `runs/live-2026-12-30.json` (PRD §9 had only judge runs and the real timeline). Judges see file-backed numbers without leaving the page.
7. **Added probe task `deploy`** (setup in place + public page check) so page changes can ship without spending credit on five handovers.
