# Daima — Product Requirements Document

Version 1.0, frozen 2026-12-30. Later changes go in `docs/PRD-DELTA.md`, never by editing this file silently.
Event: Fly.io Hack-mas 2026. Entries close 2027-01-02 08:00 UTC (09:00 Lagos). Judging and prize emails 2027-01-04 to 01-07.
Owner: DrApkFile. Repo: private `DrApkFile/daima`, branch `main`.

---

## 0. Operating rules for the agent building this

These rules bind any coding agent (or person) working in this repo until submission.

1. **One mechanism.** Daima does one thing: move a running job from a laptop to a Fly.io Sprite when the laptop goes quiet, and finish it there with the same answer. Anything that does not make that mechanism more real, more visible or more trustworthy is out of scope (see §15).
2. **The lease decides, the shell obeys.** Every decision about who runs the job lives in `src/lease.ts`, a pure function with no clock, network or disk. The warden and the laptop agent only carry out the actions it returns. A change in behaviour starts as a change in `decide()` plus a test in `test/lease.test.ts`, including the 2,000-sequence fuzz invariant.
3. **Never two runners.** Any change that could let the laptop and the Sprite run the job at the same time, or two copies on the Sprite, is a release blocker. Fencing by epoch is the only way ownership changes hands.
4. **No made-up numbers.** A number appears in the README, the page or a demo only if a file in `runs/` (or a test) produced it, with the git commit and file hashes it was produced from. Where we have no measured number we print "—".
5. **Secrets never cross into logs, commits, pages or the job.** The Sprites token stays on the laptop or in GitHub Actions secrets. The warden secret lives in a 0600 file on the Sprite. The job's environment is stripped of every `DAIMA_` secret. CI logs redact the org name and never echo secrets.
6. **Stay inside the free credit.** The Fly Free plan gives $1 of credit, no card, for 7 days (ends about 2027-01-04) and at most 3 Sprites. At most 2 Sprites exist at once; live runs are a few minutes; Sprites idle and suspend; extra Sprites are deleted after use. No card, no purchase, no new account.
7. **Nothing public without the owner.** The repo stays private. Posting on X, submitting the form, recording voice and changing Fly connector or Box settings are the owner's steps.
8. **Commits** are authored as `DrApkFile <DrApkFile@users.noreply.github.com>`, with no co-author or tool lines.
9. **Every phase ends with a named check** (§13) that a stranger can run. A phase is not done until its check passes in CI or in a recorded live run.
10. **Honest README.** Limits are stated next to claims. If the live Sprite is down, the README says how to see the recorded runs instead.

---

## 1. Mission and pitch

**Mission.** When the light goes, the job keeps going.

**The scene.** It is 11 pm in Lagos. A student has had a model training on their laptop for three hours. The power cuts out with no warning — Nigeria's national grid collapsed 12 times in 2024 alone (ThisDay, 12 Dec 2024). The laptop battery is old; in twenty minutes the laptop is dead, and so is the router, so even a laptop on battery has no internet. The training run is gone. Tomorrow they start again from zero, or from whatever they remembered to save.

**What Daima does.** You start your job with `daima run -- python train.py` instead of `python train.py`. Nothing else changes while the light is on: the job runs on your laptop at full speed. Quietly, Daima sends a heartbeat to your own Fly.io Sprite every few seconds and copies each new checkpoint there. When the heartbeats stop — battery dead, router dead, laptop lid shut — the Sprite waits out a short grace period, takes the job from the last checkpoint, holds itself awake while it works, finishes the job, publishes the results, and goes back to sleep so you stop paying. When your laptop comes back, `daima pull` brings the results home, or `daima take-back` moves the job back and carries on locally. If your laptop wakes up late and tries to keep going, it is fenced out and stops its own copy: there is never more than one runner.

**One-line pitch.** "Pull the plug on a running job and watch a Fly.io Sprite pick it up from the last checkpoint and finish with the exact same answer."

**Why a Sprite and not any server.** A Sprite is a whole computer with a persistent disk that sleeps when idle and wakes on a request, billed only while awake. That is exactly the shape of a stand-in: it must exist all the time (to notice the silence), cost nothing while the laptop is fine, wake instantly when needed, and hold the workspace on disk between naps. A VPS bills 24/7; a serverless function cannot run a three-hour job or keep a disk; a container service needs a registry and a deploy. Daima installs itself onto a Sprite with five API calls.

---

## 2. Positioning

### 2.1 The event
- Fly.io Hack-mas, 2026-12-26 to 2027-01-01, entries close 2027-01-02 08:00 UTC.
- Brief: "build a personal agent that lives on a Sprite and uses at least one Sprites connector". Built during the event. Any AI tools allowed. Multiple entries allowed.
- Submission: code link, demo, one or two sentences, plus a public post tagging Fly (`@flydotio`) on X, Bluesky, LinkedIn or Reddit. Video optional ("bonus points").
- Prizes: Grand $2,500; Second $1,500; Ugliest Sweater $1,000; **Box $1,500**; Pinecone AirPods Pro 3; WorkOS M5Stack StopWatch; Deepgram Startup Program; stickers for the top 100. Daily special challenges with credits.
- Judging criteria and judges are not published. The previous event in the same series (Hacksgiving, Nov 2026) had a panel from TypeSafe AI, **Box**, Fly.io, Pinecone, Ollama and Apify; we assume a similar panel, so a Box person likely reads our entry.

### 2.2 The field
A GitHub search on 2026-12-28 found about 260 public repos mentioning Hack-mas. The most repeated ideas:
- GitHub triage and digest agents through the GitHub connector (dozens).
- Bounty and hackathon scouts (dozens).
- Ugliest Sweater joke entries.
- "Zero-secrets / key never enters the Sprite / injection-proof" agents, often on Box — at least six in Hack-mas and three in Hacksgiving. Fly's own connector page headline says the same thing, so this story is the sponsor's brochure, repeated by half the field.
- Box receipt and document agents.

Rare or absent: power cuts or laptop-off continuity (0 hits), Nigeria (0), WhatsApp or SMS (0). The nearest neighbours are "overnight stand-in" agents that answer a coding agent's questions while you sleep (Deputy, GhostShift) and a fork-per-answer agent (ask-me-later). None of them **moves running work** from your machine to the Sprite when your machine dies.

### 2.3 Why handover is unclaimed, and why it is hard to copy in two days
"My agent keeps running when my laptop is off" is the ordinary Sprites selling point, and a judge will read the plain version as basic. Daima's claim is narrower and harder: *automatic handover with fencing and identical results*. To make that claim you need a heartbeat lease, an epoch that fences out a late laptop, all-or-nothing checkpoint commits verified by hash, a job that resumes deterministically, and a proof that the result equals an uninterrupted run. These are distributed-systems pieces most hackathon entries do not attempt, and they are exactly what a Fly engineer would poke at.

### 2.4 Which prizes we aim at
- **Grand / Second.** Our angle uses Sprites' defining features (persistent disk, wake on request, sleep when idle, keep-awake lease, services with a public URL) as the reason the product works, and it has a live proof a judge can trigger.
- **Box $1,500.** Results go to the user's Box folder through the Sprites Box connector, so they can open them on their phone while the laptop is dead. The Sprite never holds a Box token; the connector gateway adds it. Status at freeze: the code path exists and is tested against a fake gateway, but the live Sprite's Box connection is "restricted: no access policy configured" — only the owner can grant it in Fly's dashboard. Until he does, results go to an outbox folder on the Sprite and the timeline says why (§8.4).

### 2.5 What a judge must believe in 30 seconds
1. This is a real problem for real people (grid collapse statistic, Lagos scene).
2. It really works on a real Sprite (they press the button and watch it).
3. It is engineered, not faked (identical result check, fencing, numbers from runs, CI that runs the real thing).

---

## 3. Users and jobs to be done

### 3.1 Primary user: the student or indie ML builder on unreliable power
Kene is the archetype: a student in Lagos building ML and blockchain projects on one laptop, with long jobs (model fine-tunes, evaluation batches, 24-hour testnet runs) that die whenever the grid does. Money is tight, so an always-on cloud box is out of reach; pay-per-second compute that sleeps by default is affordable.

Jobs:
- "When my laptop dies mid-training, I want the training to finish anyway, so I don't lose three hours."
- "I want to know it finished, and see the result, from my phone while the laptop is dead."
- "When the light comes back, I want the results on my laptop with one command."
- "I don't want to pay for a server that sits idle 95% of the time."
- "I don't want to rewrite my job for a cloud platform."

### 3.2 Secondary users
- **Researchers and engineers anywhere with flaky power or flaky internet** (South Asia, Sub-Saharan Africa, rural areas, people on trains). Load-shedding in South Africa and Pakistan has the same shape as Nigeria's grid collapses.
- **Anyone who closes the laptop lid.** A long test suite or data scrape that should finish while you commute.
- **Teams running long CI-like jobs on dev machines** who want a cheap fallback without moving everything to the cloud.

### 3.3 Non-users (for now)
- People who need GPU jobs moved (Sprites are CPU only; see §15).
- Jobs that cannot save progress at all (Daima restarts them from zero on the Sprite, which is still better than nothing but not a handover).
- Multi-node distributed training.

### 3.4 The judge as a user
The judge has no account, no laptop setup, maybe 2 minutes. Their job: "show me it works without making me install anything." That is the judge path in §9.

---

## 4. Principles and invariants

These are the properties Daima guarantees. Each has a test.

| # | Invariant | How it is enforced | Test |
|---|---|---|---|
| I1 | **Never two runners.** At any instant at most one of {laptop, Sprite} is allowed to run the job, and at most one process runs it on the Sprite. | Lease ownership with epochs; the laptop stops its copy on any fenced reply; the Sprite kills a stale process group before starting. | `lease.test.ts` fuzz (owner and epoch rules over 2,000 random sequences); `review.test.ts` "warden restart kills the old job"; handover test "late laptop is fenced". |
| I2 | **Fencing.** Every handover bumps the epoch. Any heartbeat, stage, commit, done or take-back from an older epoch is refused with `fenced`. | `decide()` compares epochs on every event; `/stage` checks the epoch before writing. | Fuzz invariant; unit tests for each event kind. |
| I3 | **Checkpoints only move forward.** A commit with a sequence number at or below the last committed one changes nothing. | `decide()` commit rule. | Fuzz invariant `committedSeq` never decreases. |
| I4 | **All-or-nothing commits verified by sha256.** A checkpoint replaces files on the Sprite only if every staged file matches the hash the laptop computed over the bytes it sent. A crash mid-apply is finished on restart. | Hash check before apply; files copied to a temp name and renamed; a commit journal replayed on load; apply runs inside the warden's single event queue so a takeover can never start the job on a half-applied workspace. | `review.test.ts` "bad hash rejected", "journal replayed after crash", "takeover waits for apply". |
| I5 | **Same answer as an uninterrupted run** (for deterministic jobs). | The demo job uses exact arithmetic and atomic checkpoints; tests compare final weights byte for byte with a reference run. | `handover.test.ts`; live runs record `identical: true/false`. |
| I6 | **The Sprite sleeps when idle.** It holds itself awake only while it runs the job. | `keep_awake` / `release_awake` actions; idle timeout longer than the takeover window. | Lease unit tests assert the action pairs. |
| I7 | **Nothing secret leaves the warden.** The public page and its JSON carry no command arguments, no env, no secrets, no internal error text. | Public timeline uses redacted text; job env stripped of `DAIMA_*`. | `review.test.ts` "public timeline redacts", "job env has no secret". |
| I8 | **Paths cannot escape the workspace.** | `safePath` (no absolute, no `..`, no empty segments, no NUL/CR/LF), plus a check that the resolved parent directory is inside the workspace (no symlink escape). | `manifest.test.ts`, `review.test.ts` "stage traversal", "symlink escape". |

Supporting principles:
- **Deterministic core, thin shell.** The lease has no I/O; everything testable without a network.
- **The Sprite's disk is the source of truth after a handover.** A laptop that kept running offline is fenced and its local divergence is discarded; `daima pull` brings the Sprite's results.
- **Fail closed, say why.** Every failure path writes a timeline line in plain words ("Box not reachable: connector restricted, results kept on the Sprite").
- **Cheap by default.** No always-on compute. The warden is a single Node process that idles with the Sprite.

---

## 5. Full lifecycle

### 5.1 Lease states

| Owner | Meaning | Who may run the job |
|---|---|---|
| `none` | No job registered. | Nobody. |
| `laptop` | The laptop runs the job and sends heartbeats. | Laptop at current epoch. |
| `sprite` | The Sprite took over and runs the job. | Sprite only. |
| `done` | The job finished (on either side) with exit code 0; results published. | Nobody. |
| `failed` | The job failed on the laptop, or kept failing on the Sprite after `maxRestarts`. | Nobody. |

Epoch starts at 1 on `start` and increases by one on every takeover (`laptop → sprite`) and every take-back (`sprite → laptop`).

### 5.2 Transitions

| From | Event | Condition | To | Actions |
|---|---|---|---|---|
| any | `start` | (warden refuses with 409 if owner is laptop or sprite) | laptop, epoch 1 | notify "watching" |
| laptop | `beat(epoch)` | epoch matches | laptop | refresh `lastBeatAt` (never backwards) |
| any other / old epoch | `beat` | — | unchanged | reply `fenced` |
| laptop or sprite | `commit(epoch, seq)` | epoch matches, seq > committed | unchanged owner, committedSeq = seq | `apply_commit` |
| laptop | `tick(now)` | now − lastBeatAt ≥ takeoverAfterMs | sprite, epoch+1, takeoverAt = now | keep_awake, start_job(resume = committedSeq > 0), notify |
| sprite | `job_exited(0)` | — | done | publish_results, release_awake, notify |
| sprite | `job_exited(≠0)` | restarts < max | sprite, restarts+1 | start_job(resume) |
| sprite | `job_exited(≠0)` | restarts = max | failed | release_awake, notify |
| laptop | `laptop_done(epoch, 0)` | epoch matches | done | publish_results, notify |
| laptop | `laptop_done(epoch, ≠0)` | epoch matches | failed | notify |
| sprite | `take_back(epoch)` | epoch matches | laptop, epoch+1, restarts 0 | stop_job, release_awake, notify; reply new epoch |

### 5.3 Timeline of a normal power cut (production defaults)
1. `daima run -- python train.py`: the laptop registers the job (`/start`), gets epoch 1, uploads the code and any existing checkpoint (commit seq 1), then starts the job locally.
2. Every 5 s the laptop sends `/beat`. Every 10 s it scans the workspace, uploads changed files to `/stage/{epoch}/{seq}/{path}`, and commits them with their sha256 list (`/commit`).
3. Power cut at T. Heartbeats stop.
4. The warden ticks every 2 s. At T + 45 s (+ up to one tick) it decides takeover: epoch 2, holds the Sprite awake (`sprite-env keep-awake --for 15m`, renewed every 10 min), starts the job in its workspace copy with `DAIMA_RESUME=1`.
5. The job resumes from its last checkpoint and runs to the end; at most one checkpoint interval of work is redone.
6. The job exits 0. The warden publishes results (outbox, then Box if allowed), releases the awake hold, notifies. The Sprite idles and suspends after its idle timeout.
7. The laptop comes back. `daima pull` downloads changed files (results, final checkpoint). If the old `daima run` process is somehow still alive, its next beat is fenced and it kills its local job.

### 5.4 Failure modes and what happens

| # | Failure | What Daima does | Covered by |
|---|---|---|---|
| F1 | Laptop power cut | Takeover after the window, resume from last checkpoint. | Live runs, handover test. |
| F2 | Laptop on battery but router dead (no internet) | Same as F1 from the Sprite's view. When internet returns, the laptop's beat is fenced and it kills its local copy. Work it did offline is discarded (known limit, §15). | Handover test "late laptop fenced". |
| F3 | Short network blip (< window) | Beats fail, the agent keeps running and retries; no takeover. | Lease tests (beat refresh), agent logs. |
| F4 | Laptop comes back during takeover (before the Sprite job starts) | The takeover decision and the job start happen in one queued step; any beat after it is fenced. No window where both run. | Fuzz; queue design. |
| F5 | Half-written checkpoint on the laptop | Job writes atomically (temp file + rename; the helper does this for you). The scanner skips `*.tmp`, `*.part`, `*.daima-tmp`. A partially uploaded file fails its hash at commit and the whole commit is refused. | `review.test.ts` hash mismatch; helper tests. |
| F6 | Warden crashes mid-commit apply | Commit journal is replayed from staging on the next start. | `review.test.ts`. |
| F7 | Warden (or Sprite) restarts while it owns the job | `load()` reads `state.json`, kills any surviving old job process group recorded in `job.pid`, and starts the job again with resume. | `review.test.ts`. |
| F8 | Job crashes on the Sprite | Restarted with resume up to 3 times, then `failed`, last checkpoint kept, notified. | Lease tests. |
| F9 | Stale laptop sends an old-epoch commit | 409 fenced; the agent stops. Staged files for the old epoch are deleted. | Fuzz, review tests. |
| F10 | Two laptops (same config) start the same job | Second `/start` gets 409 while one is watched. | Warden test. |
| F11 | Sprite suspends while the laptop owns the job | Cannot happen while beats arrive (HTTP requests keep it awake). The idle timeout (5 min) is set above the takeover window (45 s), so after a power cut the warden is awake to decide. Startup warns if the window is not below the idle timeout. | Setup code, `main.ts` check. |
| F12 | Box upload fails or is not allowed | Results stay in the outbox on the Sprite; timeline says exactly why. | `box.test.ts`. |
| F13 | Discord webhook fails | Logged as `notify_failed`; nothing else changes. | Warden code path. |
| F14 | Upload too large | Files over 90 MB are skipped by the scanner; bodies over 95 MB are refused with 413. | Manifest tests. |
| F15 | Judge spams the demo button | One run at a time, cool-down between runs, daily cap, hard run timeout. | `demo.test.ts`. |

---

## 6. Architecture

```
 Laptop (your machine)                                Fly.io Sprite  daima-<folder>
 ┌──────────────────────────────┐   HTTPS (public URL,   ┌──────────────────────────────────────┐
 │ daima run -- python train.py │   x-daima-secret)      │ service "http" on :8080 (node)        │
 │  LaptopAgent                 │ ─────────────────────▶ │  Warden                               │
 │   • spawns the job           │  /start /beat          │   • lease (pure decide())             │
 │   • beat every 5 s           │  /stage /commit /done  │   • state.json, timeline.jsonl        │
 │   • sync checkpoints / 10 s  │  /take-back            │   • workspace/ (copy of your folder)  │
 │   • stops on "fenced"        │ ◀───────────────────── │   • runs the job on takeover          │
 └──────────────────────────────┘  replies ok / fenced   │   • keep-awake while running          │
                                                         │   • publisher → outbox → Box connector│
 Judge's browser ──────── GET / , /try/* ──────────────▶ │  JudgeDemo (public, rate-limited)     │
                                                         │   • its own Warden on 127.0.0.1       │
                                                         │   • a separate "laptop" process       │
                                                         │   • "pull the plug" = SIGKILL         │
                                                         └──────────────────────────────────────┘
 GitHub Actions (probe.yml) plays a real remote laptop for live runs; prints numbers into the job log.
```

### 6.1 Folder tree (target at submission)
```
daima/
├── README.md                    story, Try it in 30 seconds, how it works, numbers, limits
├── docs/
│   ├── PRD.md                   this file (frozen)
│   ├── PRD-DELTA.md             changes after the freeze
│   ├── DECISIONS.md             engineering calls, one line each with the reason
│   ├── REVIEW.md                adversarial review, findings, fixes, tests
│   └── GAPS.md                  gap list against the winners' bar, with status
├── src/
│   ├── lease.ts                 pure lease state machine (fencing, epochs)
│   ├── manifest.ts              safePath, scan, changed, sha256
│   ├── sprites.ts               Sprites API client (version pinned 2026-12-01)
│   ├── cli.ts                   daima setup | run | status | pull | take-back | helpers
│   ├── demo-laptop.ts           entry for the judge demo's laptop process
│   ├── laptop/agent.ts          LaptopAgent: run, beat, sync, finished, fenced, pullThePlug
│   ├── laptop/client.ts         HTTP client for the warden, FencedError
│   └── warden/
│       ├── warden.ts            Warden: HTTP routes, queue, job process, journal
│       ├── demo.ts              JudgeDemo: public "pull the plug" runs with limits
│       ├── page.ts              the public page (judge demo + real timeline)
│       ├── outbox.ts            Discord notifier, publisher (outbox → Box)
│       ├── box.ts               Box via the Sprites connector gateway
│       └── main.ts              Sprite entry point
├── helpers/
│   ├── daima_ckpt.py            checkpoint helper for Python jobs (atomic save, resume, items)
│   └── daima-steps.sh           step-skipping wrapper for shell jobs
├── examples/
│   ├── train/                   deterministic training job (the demo job)
│   ├── batch-score/             item-by-item batch job using daima_ckpt
│   └── shell-pipeline/          multi-step shell job using daima-steps.sh
├── runs/                        live run records (JSON) with manifests
├── scripts/                     live-handover.mjs, live-runs.mjs, diag.mjs, schema.mjs, sprites-probe.mjs
├── test/                        lease, manifest, handover, box, review, demo, helpers
└── .github/workflows/           ci.yml (tests + build), probe.yml (live tasks on real Sprites)
```

### 6.2 Data on the Sprite (`/home/sprite/daima`)
- `warden.js`, `demo-laptop.js`, `demo/train.py` — installed code.
- `env` (0600, owner `sprite`) — `DAIMA_SECRET`, `DAIMA_HOME`, `PORT`, `DAIMA_TAKEOVER_MS`, optional `DISCORD_WEBHOOK_URL`.
- `state.json` — `{state, spec}` written atomically on every state change.
- `timeline.jsonl` — append-only events `{at, kind, detail, public?}`.
- `workspace/` — the Sprite's copy of the job folder.
- `staging/{epoch}/{seq}/…` — uploaded files waiting for their commit.
- `commit-pending.json` — journal of a commit being applied.
- `job.pid`, `job.log` — the job process group and its output.
- `outbox/{iso-time}/` — published results.
- `demo/` — judge demo state: `runs.jsonl`, `reference.json`, per-run folders (cleared each run).

---

## 7. Service spec

### 7.1 Warden HTTP routes (all on port 8080)

Authentication: header `x-daima-secret: <secret>`, compared in constant time. Missing or wrong → 401 `{"error":"unauthorised"}`.

| Method | Path | Auth | Body | Reply |
|---|---|---|---|---|
| GET | `/healthz` | public | — | `{"ok":true}` |
| GET | `/` | public | — | HTML page: judge demo + real timeline |
| GET | `/timeline.json` | public | — | `{owner, epoch, committedSeq, lastBeatAt, now, timeline[]}`; timeline entries use public (redacted) text |
| GET | `/progress.json` | public | — | the job's own `progress.json` (step, total, accuracy, where) or `null` |
| GET | `/runs.json` | public | — | summary of recorded judge runs: count, identical count, takeover p50/p95 |
| GET | `/try/state.json` | public | — | judge demo state (phase, progress on each side, run record, limits) |
| POST | `/try/start` | public, rate-limited | — | 200 `{ok, id}`; 409 busy; 429 cool-down or daily cap |
| POST | `/try/plug` | public | — | 200 `{ok}`; 409 if no laptop phase is running |
| GET | `/status` | secret | — | `{state, running, command, timeline}` (full text) |
| POST | `/start` | secret | `{command: string[], env?: {NAME: value}}` | 200 `{kind:"ok", epoch:1}`; 400 bad command/env; 409 already watched |
| POST | `/beat` | secret | `{epoch}` | `{kind:"ok"|"fenced", epoch, owner?}` |
| PUT | `/stage/{epoch}/{seq}/{path}` | secret | raw bytes (≤ 95 MB) | 200 `{ok, sha256}`; 400 bad path; 409 fenced; 413 too large |
| POST | `/commit` | secret | `{epoch, seq, files:[{path, sha256}]}` | 200 ok; 409 fenced; 422 a staged file missing or wrong hash |
| POST | `/done` | secret | `{epoch, code}` | 200 ok; 409 fenced |
| POST | `/take-back` | secret | `{epoch}` | 200 `{kind:"ok", epoch:new}`; 409 fenced |
| GET | `/manifest` | secret | — | `{path: {path, sha256, size}}` of the Sprite workspace |
| GET | `/file?path=` | secret | — | file bytes; 400 bad path; 404 missing |
| GET | `/log` | secret | — | last 20 KB of the job's output |

Rules for `/start` env: at most 50 entries, names `^[A-Z][A-Z0-9_]{0,63}$`, values ≤ 2,000 chars, and never `DAIMA_*`, `LD_*`, `NODE_OPTIONS`, `PATH`, `HOME`, `PYTHONPATH`, `PYTHONSTARTUP`.

### 7.2 Laptop agent API (`src/laptop/agent.ts`)
- `new LaptopAgent({workspace, command, client, beatMs=5000, syncMs=10000, resume?, epoch?, env?, log?})`
- `run(): Promise<AgentEnd>` — registers (or uses the given epoch), syncs once, spawns the job, starts timers. Resolves `{kind:"finished", code}` or `{kind:"fenced", epoch, owner}`.
- `sync()` — scan, upload changed files to staging, commit with hashes of the bytes actually sent; single-flight.
- `pullThePlug()` — test and demo hook: SIGKILL the job and stop every timer, tidy nothing.
- `download(client, into, only?)` — copy changed files from the Sprite workspace.

### 7.3 CLI (`dist/cli.js`, bin `daima`)
| Command | What it does |
|---|---|
| `daima setup` | Creates (or updates in place) the Sprite `daima-<folder>` (override with `DAIMA_SPRITE`), writes warden, demo laptop, demo job and a fresh secret, restarts the service, sets idle timeout 5 min, makes the URL public (the warden checks its own secret), waits for health, writes `.daima/config.json` (0600). `DAIMA_FRESH=1` deletes and recreates. |
| `daima run -- CMD…` | Runs CMD here under watch. `DAIMA_PASS_ENV=A,B` sends those settings so the Sprite runs the same job. |
| `daima status` | Prints lease state, whether the job runs on the Sprite, recent timeline. |
| `daima pull` | Downloads changed files from the Sprite workspace. |
| `daima take-back -- CMD…` | Takes the job back (new epoch), downloads the workspace, continues locally with resume. |
| `daima helpers` | Copies `daima_ckpt.py` and `daima-steps.sh` into the current folder. |

Environment: `SPRITES_TOKEN` (required for setup), `SPRITES_ORG` (fallback only), `DAIMA_TAKEOVER_MS` (installed into the warden), `DISCORD_WEBHOOK_URL` (optional, installed into the warden env file).

### 7.4 Job contract
A job Daima can move:
1. Lives in the folder where you run `daima run` (files under 90 MB; `.git`, `node_modules`, `__pycache__`, `.venv`, `.daima` are skipped).
2. Saves progress atomically (temp file, then rename) — `daima_ckpt.py` does this.
3. Resumes when `DAIMA_RESUME=1` is set.
4. Writes final outputs under `results/` (published on completion).
5. Optionally writes `progress.json` `{step, total, …}` for the page.
6. Is deterministic if you want identical results across machines (avoid floating-point library calls that differ by platform; seed RNGs by step).
Daima sets `DAIMA_WHERE` (`laptop`/`sprite`) and `DAIMA_WORKSPACE`.

---

## 8. Sponsor integration (Sprites)

### 8.1 API facts used (verified 2026-12-28)
- Base `https://api.sprites.dev/v1`; headers `Authorization: Bearer <token>` and `Sprites-Api-Version: 2026-12-01` (**pinned**; without it the API answers as Sprites 1).
- Organization name from `GET /sprites` → `.org.name`.
- `POST /sprites {name}` creates (NDJSON stream; check for `"type":"error"`).
- `PUT /sprites/{n}/fs/write?path=&mode=` writes a file (≤ 16 MiB, owned by root → `chown` via exec as root).
- `POST /sprites/{n}/exec {argv|command, timeout_ms ≤ 600000, user, stream}` — HTTP 200 even on failure; read the final `exit_status` and any error line.
- `PUT /sprites/{n}/services/{svc} {endpoint{port,protocol}, process{shell|argv}, restart, desired_state}` — every Sprite serves its URL from the `http` service on port 8080.
- `PUT /sprites/{n} {config:{idle_timeout_ms, auto_idle}}` (NDJSON) and, in a request of its own, `{url_settings:{auth:"public"}}` (JSON).
- `POST /sprites/{n}/keep-awake {duration_ms ≤ 3600000}`; inside a Sprite `sprite-env keep-awake --for 15m` (no token needed inside).
- Idle means no exec, shell, connection or keep-awake lease for `idle_timeout_ms` (10 s – 24 h, default 30 s); idle Sprites suspend and the next request finds processes as they were.
- Connectors from inside: `GET http://sprite.internal/v1/gateway/list` → `connections[]` with `gateway_base_url`, `restricted[]` with `access_reason`.
- `DELETE /sprites/{n}` is permanent.

### 8.2 Sprites features and why Daima needs each
| Feature | Daima's use |
|---|---|
| Persistent disk | Workspace copy, state and timeline survive naps and restarts. |
| Wake on request | The laptop's first beat or a judge's page visit wakes it. |
| Sleep when idle | No job, no bill. |
| Keep-awake lease | Held only while the Sprite runs the job. |
| Services with restart always | The warden comes back after a crash or a host move, and resumes the job. |
| Public URL | One URL for the laptop API (secret-guarded) and the judge page. |
| Connectors (Box) | Results to Box without a token on the Sprite. |

### 8.3 Credit and limits
Free plan: $1 credit, no card, 7 days, 3 Sprites. Daima uses one Sprite (`daima-daima-live`) for both the real warden and the judge demo. Live measurement runs reuse it (update in place, no recreate). Published prices (metered while awake): $0.0385 per CPU-hour, $0.021875 per GB-hour of memory.

### 8.4 Box connector
- Publisher always copies results to `outbox/` first, then asks the gateway list for a Box connection.
- Three outcomes, each written to the timeline: uploaded (`Box: Daima/<run>`), restricted (`Box not reachable: <access_reason>; results kept on the Sprite in outbox/…`), not linked (`No Box connection on this Sprite; results kept…`).
- Upload creates `Daima/` at the Box root (or reuses it on 409) and a run subfolder, then uploads each top-level result file.
- The owner's step: in Fly's dashboard, give the Box connector an access policy that includes this Sprite. We never change it ourselves.

---

## 9. Judge-facing page

### 9.1 The 30-second path
URL: the live Sprite's public address (in the README's first screen). No account.
1. The page opens on a headline ("Pull the plug. Watch the job move.") and two cards: **Laptop** and **Fly.io Sprite**, each with a progress bar.
2. Judge presses **Start a job** (one at a time; if busy they watch the current run). A real training job starts on the "laptop" (a separate process on the Sprite that runs the real `LaptopAgent` code against its own warden over HTTP), heartbeats tick, checkpoints appear.
3. Judge presses **Pull the plug** (or it is pulled automatically 15 s in). The laptop process group is SIGKILLed: job and heartbeats stop dead.
4. A countdown shows the takeover window (8 s for the demo). The Sprite card lights up: "Took over from checkpoint N", progress continues from that step.
5. Done: "Same answer as an uninterrupted run ✓" (sha256 of `results/model.json` against a reference run of the same job), takeover delay in seconds, steps redone.
6. Below: "Every judge run so far" (count, identical count, takeover p50/p95), and the real laptop's last handover timeline.

### 9.2 Honesty on the page
The page says plainly: "Here the laptop is played by a separate process on this Sprite, so you can trigger it. A real laptop-to-Sprite handover over the internet is recorded in the runs table (GitHub Actions runner as the laptop)."

### 9.3 Design
Dark, high-contrast, one accent (amber, "the light"), big tabular numbers, no framework, one HTML string with a small script polling every second. Works on a phone. All text escaped.

---

## 10. Security and privacy

- **Secret header.** Every mutating and private route needs `x-daima-secret`; constant-time compare. Secret: 24 random bytes, base64url, generated at setup, stored on the laptop in `.daima/config.json` (0600) and on the Sprite in `env` (0600, owner `sprite`). Never in the service definition, never in logs.
- **Sprites token** stays on the laptop (setup only) or in GitHub Actions secrets. The Sprite URL is public so the laptop does not need to send the Sprites token on every beat; the warden's secret guards the API.
- **Env cleaning.** Laptop-supplied env is validated (§7.1). The job on the Sprite gets the warden's environment **minus every `DAIMA_*` variable** plus the cleaned spec env and Daima's own `DAIMA_RESUME/WHERE/WORKSPACE`. The judge demo job never sees the main secret.
- **Public routes** expose only: lease owner, epoch, checkpoint number, timestamps, redacted timeline text (program name and script, never other arguments; internal errors shown as "warden error (details private)"), the job's own `progress.json`, and judge-demo state. No env, no file listing, no logs.
- **Paths.** `safePath` everywhere a path crosses the wire; the resolved parent must be inside the workspace (symlinks planted by a job cannot redirect writes or reads); malformed percent-encoding → 400.
- **Resource abuse.** Bodies ≤ 95 MB (413), JSON ≤ 1 MB; judge demo: one run at a time, 10 s cool-down, 40 runs per UTC day, 150 s hard timeout per run, auto-plug at 15 s.
- **Discord webhook** accepted only for `discord.com`/`discordapp.com` webhook URLs.
- **Box** token never on the Sprite (connector gateway).
- **Threat we do not cover:** someone with the warden secret can run any command as the `sprite` user on your Sprite (that is the product: it runs your job). Keep `.daima/config.json` private.

---

## 11. Testing strategy and verify commands

| Layer | What | Where |
|---|---|---|
| Lease unit + fuzz | Every transition; 2,000 random event sequences checking owner/epoch/committedSeq invariants | `test/lease.test.ts` |
| Manifest | safePath accept/reject table, scan skip rules, changed() | `test/manifest.test.ts` |
| Handover end-to-end (local stand-in) | Real warden + real agent + real `train.py`; plug pulled mid-run; result equals reference; late laptop fenced; take-back | `test/handover.test.ts` |
| Adversarial | Double takeover after warden restart, stale laptop, half-written checkpoint, journal replay, takeover waits for apply, secret leakage to job env and public timeline, path traversal and symlink escape in stage/file | `test/review.test.ts` |
| Judge demo | Start → plug → takeover → identical; busy 409; cool-down 429; daily cap; timeout | `test/demo.test.ts` |
| Helpers | Kill each example mid-run, resume, compare with uninterrupted output | `test/helpers.test.ts` |
| Box | Gateway outcomes (uploaded, restricted, none) against a fake gateway | `test/box.test.ts` |
| Live on real Sprites | GitHub runner as laptop; N handovers; numbers + manifest printed to the log; committed to `runs/` | `scripts/live-runs.mjs` via `probe.yml task=runs` |

Verify commands:
```
npm ci && npx tsc -p tsconfig.json && npm test && npm run build     # CI does exactly this
gh workflow run probe.yml -f task=runs                               # live handovers on the real Sprite
gh workflow run probe.yml -f task=diag                               # Sprite health, services, connectors
```

---

## 12. Demo script (~2:20)

| Scene | Time | Picture | Words (gist; teleprompter version written separately) |
|---|---|---|---|
| 1 | 0:00–0:15 | Dark room, laptop screen with a training run; lights cut | "In Lagos the light goes without warning. Nigeria's grid collapsed twelve times in 2024. When it goes, my laptop dies, and so does the job it was running." |
| 2 | 0:15–0:30 | Terminal: `daima run -- python train.py` | "So I start my jobs with Daima. Same command, one word in front." |
| 3 | 0:30–0:50 | Page: Laptop card running, checkpoints ticking | "While the light is on, the job runs on my laptop. Daima sends a heartbeat to my Fly.io Sprite and copies every checkpoint there." |
| 4 | 0:50–1:15 | Press "Pull the plug"; countdown; Sprite card lights | "Pull the plug. The heartbeats stop. After a short wait the Sprite takes the job from the last checkpoint and keeps going." |
| 5 | 1:15–1:35 | Done: "Same answer as an uninterrupted run ✓" | "It finishes with exactly the same answer as a run that was never interrupted — byte for byte." |
| 6 | 1:35–1:55 | Code: lease.ts epochs, fuzz test; laptop returns and is fenced | "If my laptop wakes up late, it's fenced out and stops its own copy. Never two runners. Two thousand random event orders in the tests." |
| 7 | 1:55–2:10 | Numbers table, Box folder (if granted) | "Real numbers from real Sprites: takeover time, identical every time. Results land in Box so I can check from my phone." |
| 8 | 2:10–2:20 | End card: logos, repo and live link | "Daima. When the light goes, the job keeps going." |

---

## 13. Build phases

**Day 0 gate (passed Dec 28).** A real Sprite took over a real job after a simulated power cut and produced an identical result (largest weight difference 0, takeover 46 s after the cut, from checkpoint 5). Had this failed, the angle would have been dropped.

| Phase | Content | Named check |
|---|---|---|
| P1 Core (done Dec 28) | Lease, warden, agent, CLI, demo job, local handover tests, CI | `npm test` green (42 tests) |
| P2 Live proof (done Dec 28) | Sprite setup from CI, power cut at 45 s, compare with reference | probe `task=live` exits 0 with `identical: true` |
| P3 Hardening | Adversarial review fixes (journal, queue-applied commits, process-group kill, env strip, public redaction, symlink guard, staging cleanup, tmp skip, Box reasons) | `test/review.test.ts` green |
| P4 Helpers | `daima_ckpt.py`, `daima-steps.sh`, `daima helpers`, examples batch-score and shell-pipeline | `test/helpers.test.ts`: kill + resume equals uninterrupted, for both |
| P5 Judge demo | JudgeDemo, demo laptop entry, new page, limits | `test/demo.test.ts` green; live page `/try/state.json` answers on the Sprite |
| P6 Numbers | In-place setup; ≥ 5 live handovers from CI; runs file with manifest | `runs/live-*.json` with n ≥ 5, all identical, committed |
| P7 Docs | README rewrite, REVIEW, GAPS, DECISIONS, PRD-DELTA | README numbers all trace to `runs/` |
| P8 Submission (owner) | Video voice take, X post, form | Owner confirms submitted |

Time cap: three days of work, five at most; entries close Jan 2.

---

## 14. Deployment, acceptance and submission

Deployment: `probe.yml task=runs` (or `live`) installs the current build onto `daima-daima-live` from CI using the `SPRITES_TOKEN` repo secret. No manual steps.

Acceptance (all must hold before the owner submits):
1. CI green on `main`.
2. Live page loads, Start → Pull the plug → Done works, "identical" shows ✓.
3. `runs/` has ≥ 5 live handovers, all identical; README table matches the file.
4. README opens with the scene and "Try it in 30 seconds".
5. No secret in the repo (`git grep` for `fm2_`, `DAIMA_SECRET=` values).
6. Sprite count ≤ 2.

Submission (owner's steps): fill the Hack-mas form (code link — repo must be readable by judges, so the owner decides when to make it public or share access; demo link; two sentences), record the voice take for the video, post on X tagging Fly. Suggested two sentences: "Daima moves your running job from your laptop to a Fly.io Sprite the moment the power goes, and finishes it from the last checkpoint with exactly the same answer. Press 'Pull the plug' on the live page to watch a real handover."

---

## 15. Known limits and out of scope

Known limits:
- Moves files and restarts the command; it does not move process memory. A job that never saves progress restarts from zero on the Sprite.
- Work the laptop does while offline after a takeover is discarded when it is fenced.
- Sprites are CPU only and run in one region (Virginia); large checkpoints take time to upload from Lagos; files over 90 MB are skipped.
- The job must be runnable on the Sprite's image (Python 3 and Node available; other dependencies must be installed by the job or by hand).
- The takeover window is a trade-off: shorter means faster takeover but more false takeovers on flaky links (fencing keeps false takeovers safe, but they waste the laptop's run).
- One job per warden at a time.
- The free credit ends around Jan 4; the live page may stop during judging (§Risk R1).

Out of scope: GPU jobs, multi-node jobs, live process migration (CRIU), multi-user accounts, a hosted SaaS, Windows-specific packaging, automatic dependency installation, merging laptop-offline work back.

---

## 16. Stack reference

- Node 22, TypeScript 5.9 (strict, `noUncheckedIndexedAccess`), esbuild bundle to `dist/cli.js`, `dist/warden/main.js`, `dist/demo-laptop.js`; no runtime dependencies.
- Vitest 5 for tests; Python 3.12 in CI for jobs; bash for the shell helper.
- Sprites API version `2026-12-01`.
- GitHub Actions: `ci.yml` (typecheck, test, build), `probe.yml` (tasks `sprites`, `live`, `runs`, `diag`, `schema`).

---

## 17. Evaluation design

The claim: *"When the laptop goes quiet, the Sprite takes over within the window and finishes with the same answer, every time, for pennies."* Numbers that prove it:

| Metric | Definition | Source | Target |
|---|---|---|---|
| Takeover delay | Time from the power cut (SIGKILL on the runner) to the Sprite's `job_start` timeline entry. | `runs/live-*.json` per run | p50 ≈ window + ≤ 3 s; p95 ≤ window + 5 s |
| Detection overshoot | Takeover delay minus the configured window. | same | p95 ≤ 5 s |
| Work redone | Steps between the last committed checkpoint and the cut. | job progress at cut vs resume step | ≤ one checkpoint interval |
| Identical-result rate | Share of runs where `results/model.json` sha256 equals the reference run's. | same | 100% |
| Sprite seconds per handover | Wall seconds from takeover to done (Sprite holding itself awake for the job). | timeline timestamps | reported, no target |
| Cost per handover (estimate) | Sprite seconds × published price for the stated CPU/memory assumption, labelled as estimate. | derived | reported |
| Judge runs | Count, identical count, takeover p50/p95 of judge-triggered runs. | `/runs.json` on the live page | reported live |

Sample: at least 5 live handovers from GitHub Actions to the real Sprite, with power cuts at different points (seeded schedule), with the production takeover window (45 s). Each run file records the git commit, sha256 of `dist/warden/main.js`, `dist/cli.js` and `examples/train/train.py`, job settings, runner region, and every per-run measurement. p50/p95 computed by nearest-rank over the runs in the file.

## 18. Risk register

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | Free $1 credit ends ~Jan 4, mid-judging; Sprite stops, live page dies | High | High | Keep runs short; one Sprite; judge demo caps; README links recorded runs and video so the claim survives a dead page; owner may choose to add credit (his decision, not ours) | Owner decides |
| R2 | Box access never granted | Medium | Medium (Box prize) | Graceful fallback with explicit reason; README says "Box: waiting on access grant" truthfully | Owner (2-minute dashboard step) |
| R3 | Judges spam the demo and drain credit | Low | High | One at a time, cool-down, daily cap 40, 150 s timeout | Built |
| R4 | Sprites API change before judging | Low | High | Version pinned; diag task to check | Built |
| R5 | Repo private at judging time; judges can't read the code | Medium | High | Owner decides when to make public or grant access | Owner |
| R6 | A judge reads "laptop played by a process on the Sprite" as fake | Medium | Medium | Page states it plainly and links the CI runs where a remote machine is the laptop | Built |
| R7 | Live run flakes in CI (network) | Medium | Low | Retry once per cycle; record failures honestly in the run file | Built |
| R8 | Field copies the angle late | Low | Low | Fencing + identical-result proof is hard to copy in two days | — |

## 19. Business case

- **Market.** Hundreds of millions of people work on unreliable grids: Nigeria (grid collapses 12 times in 2024), South Africa (years of load-shedding), Pakistan, India's rural areas, Lebanon. The ML-student and indie-developer slice of them runs long jobs on single laptops. Beyond power, everyone closes laptop lids.
- **Why they pay.** A lost three-hour run costs a day; a GPU-less student's whole week can hinge on one training job. Daima's cost is the Sprite seconds of the takeover only — a few cents per power cut — because the Sprite sleeps otherwise.
- **Why Fly benefits.** Daima turns Sprites into "insurance for your laptop": an always-there, near-zero-idle-cost computer — exactly the Sprites pitch ("the computer needs a cloud around it"). Each Daima user is a Fly account that wakes Sprites at the worst moments of their week and remembers who saved them.
- **Path.** Open-source CLI (free) → one-command setup → paid tier later for GPU fallbacks via Fly Machines, team dashboards and longer retention. Distribution through Nigerian and African developer communities, university ML clubs and the hackathon circuit.
- **Moat.** The trust layer (fencing, verified commits, identical results) and the job helpers, not the infrastructure.
