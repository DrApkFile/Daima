# Gap list against the winners' bar

Written 2026-12-30 before the fixes, then updated with each item's status. The bar comes from studying past winners: one mechanism proven live, a 30-second judge path a judge can press with no account, real numbers with run manifests, CI running the real thing, a fresh adversarial review, an honest README.

| # | Gap | Bar item | Status |
|---|---|---|---|
| a | Judges can only read about one past handover; they cannot trigger one. Need a live "Pull the plug" button on the public page. | 30-second judge path | open |
| b | Only our demo script resumes. Ordinary jobs need a small checkpoint helper (Python + shell) with two real examples. | One mechanism, usable | open |
| c | One live handover, no distribution. Need ≥ 5 live handovers with takeover p50/p95, identical-result rate, Sprite seconds, and a run manifest. | Real numbers | open |
| d | Box upload never run live. Blocked on the owner's access grant; code must fail gracefully and say why. | Partner prize | open (blocked on owner) |
| e | No fresh adversarial review (double takeover, stale laptop, half-written checkpoint, laptop back mid-takeover, secret leakage, path traversal). | Fresh review | open |
| f | README does not open with "Try it in 30 seconds", has no numbers table from files. | Honest README | open |
| g | CI runs unit and local end-to-end tests; the real-Sprite run is manual (probe). | CI running the real thing | open (live runs stay manual to protect the free credit) |
