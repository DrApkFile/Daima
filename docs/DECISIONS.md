# Engineering decisions

Calls made without the owner, one line each with the reason. Change any of them by saying so; each is small to reverse.

## Dec 28 (first build)
1. **Lease as a pure function** (`decide(state, event) → state + actions`): every ownership rule is testable without a network, and fuzzable.
2. **Epoch fencing over timestamps**: clocks on a laptop and a Sprite disagree; an integer that only goes up does not.
3. **Laptop sends the job's settings (`DAIMA_PASS_ENV`) with `/start`**: the Sprite must run the same job, not a default one.
4. **Demo job uses only + − × ÷**: maths libraries can differ in the last bit between machines; exact arithmetic makes "identical result" a fair test.
5. **Public Sprite URL guarded by the warden's own secret**: the laptop never sends the Sprites token on every beat, and the token never needs to live anywhere but setup.
6. **Takeover window 45 s by default**: long enough to ride out a normal Wi-Fi blip, short next to a power cut; configurable with `DAIMA_TAKEOVER_MS`.

## Dec 30 (overnight)
7. **Judge demo runs on the same live Sprite, not a second Sprite**: the free plan allows 3 Sprites and $1 of credit; a second Sprite doubles awake time and setup risk for no gain in honesty.
8. **The demo's laptop is a separate OS process running the real `LaptopAgent` over real HTTP**, and "pull the plug" SIGKILLs its whole process group: same code path as a real laptop, and a cut that tidies nothing up.
9. **The page says plainly that the demo laptop lives on the Sprite** and points to the CI runs for remote-machine handovers: a judge who finds this out alone would trust nothing else.
10. **Each demo run gets a fresh warden on 127.0.0.1 with a throwaway secret**: judge runs can never touch the real warden's lease, workspace or secret.
11. **Demo settings: 400 steps, 0.075 s per step, checkpoint every 20 steps, 8 s takeover window, auto-plug at 15 s**: the whole run fits in about 40 seconds, so a judge sees start, cut, takeover and the verdict without waiting.
12. **Demo limits: one run at a time, 10 s cool-down, 40 runs per UTC day, 150 s timeout**: caps worst-case spend on a public button to well under an hour of awake time a day.
13. **"Identical" in the demo = sha256 of `results/model.json` equals a reference run of the same job with no sleep**, computed once on the Sprite and cached by job settings + `train.py` hash.
14. **Commit apply moved inside the event queue** (was in the HTTP handler): closes the window where a takeover could start the job on a half-copied workspace.
15. **Commit journal (`commit-pending.json`) replayed on start**: a crash mid-apply finishes the commit instead of leaving a mixed workspace.
16. **Job in its own process group; leftover group killed on restart only if its cwd is our workspace**: prevents two copies after a warden crash without risking a reused pid.
17. **Job environment drops every `DAIMA_*` variable**: the job is user code and has no reason to see the warden secret.
18. **Public timeline shows only program + script name**: arguments can carry keys; the full command stays behind the secret.
19. **Scanner skips `*.tmp`, `*.part`, `*.daima-tmp`, `*~`**: those are files mid-write by definition.
20. **Idle timeout 120 s (was 5 min)**: still far above the 45 s takeover window, and cuts the awake time after each visit or job by more than half.
21. **Keep-awake lease 3 min renewed every minute (was 15 min every 10)**: after the job ends the Sprite can nap within 3 minutes instead of 15.
22. **`daima setup` updates an existing Sprite in place** (stop/start the service, wait until the new secret is accepted): same URL and disk, no delete/recreate on every deploy; `DAIMA_FRESH=1` still recreates.
23. **Checkpoint helpers are single files copied into the job folder (`daima helpers`), not a package**: Daima ships the job folder to the Sprite, so a helper inside it travels along with no install step on either side.
24. **Python helper: atomic JSON state + an append-only item ledger with fsync**: covers both shapes of long job (a loop with state, a batch of independent items).
25. **Shell helper records `each` progress in the output file itself**: the record of what is done and the results can never disagree.
26. **Live measurements use the production 45 s window, five cuts at fixed, spread-out moments (18, 31, 24, 38, 27 s)**: numbers describe what a user actually gets, and reruns are comparable.
27. **Takeover delay reported three ways** (cut→takeover across two clocks, last beat→takeover on the Sprite's clock, cut→observed on the runner's clock): no single clock covers both machines, so we show all three and say which is which.
28. **Live runs stay a manual workflow, not on every push**: each run spends free credit; CI runs the full local handover suite on every push instead.
29. **Box stays as-is (outbox first, Box if allowed, reason recorded)**: the access grant is the owner's setting in Fly's dashboard; we do not touch connector policy.
30. **Numbers in the README only from `runs/*.json`**; anything not measured shows "—".
