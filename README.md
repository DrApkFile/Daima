# Daima

**When the light goes, your running job moves to a Fly.io Sprite and finishes with the same answer.**

![CI](https://github.com/DrApkFile/Daima/actions/workflows/ci.yml/badge.svg)

[![The live judge page after a power cut: the laptop died at step 180, the Sprite finished at step 400 with the same answer](docs/live-page.png)](https://daima-daima-live-cao2h.sprites.app/)

A personal agent that lives on your Fly.io Sprite, watches your laptop's long job, and takes it over when the power cuts out. *Daima* is Swahili for "always". Built for Fly.io Hack-mas 2026.

## Try it in 30 seconds

Open **https://daima-daima-live-cao2h.sprites.app/** (no account, nothing to install).

1. Press **Start a job**. A real training job starts on the "laptop" and copies a checkpoint to the Sprite every couple of seconds.
2. Press **Pull the plug** whenever you like (it pulls itself after 15 s). The laptop's job and its heartbeats die at once.
3. About 8 seconds later the Sprite takes over from the last checkpoint. About 20 seconds after that it finishes and checks its answer against a run that was never interrupted: **"Same answer as an uninterrupted run ✓"**.
4. The Sprite then sends the results to Box through the Sprites Box connector, with no Box token on the Sprite. The "What just happened" list shows the Box folder it used.

So that you can trigger it, the laptop on that page is a separate process on the same Sprite, running Daima's real laptop agent over HTTP; the button kills its whole process group. Handovers with a real remote machine as the laptop are in the numbers below. One run at a time, and a daily cap, because it runs on Fly's free credit.

## The problem

It is 11 pm in Lagos. A model has been training on a laptop for three hours. The power cuts out with no warning — Nigeria's national grid collapsed 12 times in 2024 ([ThisDay](https://www.thisdaylive.com/2024/12/12/national-power-grid-collapses-again-12th-time-this-year-alone/)). The battery is old; the router died with the grid, so even a laptop on battery is offline. The training run is gone, and tomorrow starts from zero.

It isn't only Lagos. Businesses in Bangladesh and Pakistan lose power more than 20 times in a typical month (26.2 and 22, World Bank Enterprise Surveys, 2022), in Iraq 12.3 times (2022) and in South Africa 7.7 times (2020) ([World Bank data via Our World in Data](https://ourworldindata.org/grapher/power-outages-in-firms-per-month)). And more people than ever build and fine-tune their own models: Hugging Face reached 13 million users and more than 2 million public models in 2025, and independent developers' share of downloads grew from 17% to 39% ([Hugging Face, March 2026](https://huggingface.co/blog/huggingface/state-of-os-hf-spring-2026)).

## What Daima does

```
daima run -- python train.py
```

- The job runs on your laptop as usual. Every 5 s Daima sends a heartbeat to your own Sprite; every 10 s it copies the files that changed (your checkpoint) there, each one checked by sha256.
- When the heartbeats stop for 45 s, the Sprite takes the job, holds itself awake, and resumes it from the last checkpoint.
- When the job finishes, results are saved (and sent to Box when allowed), and the Sprite goes back to sleep, so you pay only while it works.
- When the laptop comes back, `daima pull` brings the results home, or `daima take-back -- python train.py` moves the job back. A laptop that wakes up late is fenced out and stops its own copy.

## Numbers

Five handovers on the real Sprite, with a GitHub Actions runner as the laptop talking to the Sprite over the internet, the production settings (45 s grace period, heartbeat 5 s, checkpoint copy every 10 s), and the power cut at five different moments of a 1,200-step training job. Source: [`runs/live-2026-12-30.json`](runs/live-2026-12-30.json) (workflow run 52663969640, commit `04db3a2`, file hashes inside).

| Run | Power cut at | Sprite resumed from | Steps redone | Last heartbeat → takeover | Job time on Sprite | Same answer |
|---|---|---|---|---|---|---|
| 1 | step 300 | step 150 | 150 | 46.2 s | 53.0 s | ✓ |
| 2 | step 600 | step 550 | 50 | 46.8 s | 32.9 s | ✓ |
| 3 | step 450 | step 350 | 100 | 46.8 s | 42.9 s | ✓ |
| 4 | step 750 | step 550 | 200 | 45.7 s | 32.8 s | ✓ |
| 5 | step 500 | step 350 | 150 | 46.0 s | 42.9 s | ✓ |

- **Same answer as an uninterrupted run: 5 of 5** (sha256 of the final weights equal to a reference run).
- **Takeover:** median 46.2 s from the last heartbeat, slowest 46.8 s, against a 45 s grace period: the warden notices the silence within 2 s of the deadline (it checks every 2 s).
- **Work redone:** at most 200 of 1,200 steps, i.e. at most one copy interval (10 s) of work.
- **Sprite time:** median 42.9 s of job time per handover, 204.5 s for all five.
- The judge button on the live page keeps its own running tally (`/runs.json`).

Reproduce: `gh workflow run probe.yml -f task=runs -f runs=5` (needs the repo's Sprites secret). Since the measured commit, only the public page and docs have changed (`git diff --stat 04db3a2 -- src` shows `page.ts` and `recorded.ts` only), so the file hashes in the run record differ from today's build for that reason alone.

## Against the plain way

The same five power cuts, set against what happens without Daima. Built from the run record by `scripts/baseline.mjs` into [`runs/baseline-2026-12-30.json`](runs/baseline-2026-12-30.json).

| | Finished while the light was out | Steps done again (median of 1,200) | From the cut to a finished result (median) |
|---|---|---|---|
| **Daima** | **5 of 5** | **150** | **89 s** |
| Checkpoints copied to the cloud, resumed by hand | 0 of 5 | 150 | only after the light returns |
| Nothing (the usual case) | 0 of 5 | 500 | only after the light returns, then the whole job again |

The two plain rows are not separate runs: with the laptop dead and nobody to resume the job, nothing runs until the light comes back, so their numbers follow from where each cut happened.

## Why it can be trusted

- **Never two runners.** Every handover bumps an epoch number. Heartbeats, uploads, commits and take-backs from an older epoch are refused, and the laptop stops its job the moment it hears "fenced". On the Sprite the job runs in its own process group; if the warden itself crashes and restarts, it kills the old group before starting again. A fuzz test drives the lease through 2,000 random event sequences and checks that the laptop and the Sprite are never both allowed to run. Proof: [fuzz test](test/lease.test.ts#L110), [late laptop fenced in a real handover](test/handover.test.ts#L81), [every old-epoch request refused](test/review.test.ts#L91), [crashed warden's job killed first](test/review.test.ts#L114).
- **All-or-nothing checkpoints.** Files are staged, each is checked against the sha256 the laptop computed over the bytes it sent, then moved in by temp file and rename, inside the same queue that decides takeovers. A crash mid-move is finished from a journal on restart. Checkpoints only move forward. Proof: [hash mismatch refused, nothing changed](test/review.test.ts#L48), [half-applied commit finished after a restart](test/review.test.ts#L70), [file still being written never shipped](test/review.test.ts#L62), [older checkpoints ignored](test/lease.test.ts#L69).
- **Same answer.** The demo job uses exact arithmetic so laptop and Sprite agree to the bit; the tests and the live runs compare final weights with an uninterrupted run. Proof: [handover test](test/handover.test.ts#L48), [judge demo test](test/demo.test.ts#L48), [five live runs](runs/live-2026-12-30.json).
- **Nothing secret on the public page.** It shows the program name, never its arguments; the job never sees the warden's secret; paths can't escape the workspace, not even through a symlink. Proof: [secret kept from the job](test/review.test.ts#L145), [public page shows no arguments](test/review.test.ts#L150), [path traversal refused](test/review.test.ts#L171), [symlink escape refused](test/review.test.ts#L185).
- **Reviewed by trying to break it.** [`docs/REVIEW.md`](docs/REVIEW.md) lists 17 attacks (double takeover, stale laptop, half-written checkpoint, laptop back mid-takeover, secret leakage, path traversal…), what each found, and the test that now guards it.
- **CI runs the real thing locally** on every push: the real warden, the real laptop agent and real jobs, cut off mid-run (67 tests). Live runs on the real Sprite are a manual workflow so they don't spend the free credit on every push.

## Use it on your own job

```
npm ci && npm run build
export SPRITES_TOKEN=fm2_...        # Sprites token from the Fly.io dashboard
cd your-project
node /path/to/daima/dist/cli.js setup        # makes (or updates) the Sprite daima-<folder>, installs the warden
node /path/to/daima/dist/cli.js run -- python3 train.py
```

A job Daima can move saves its progress and resumes when `DAIMA_RESUME=1` is set. Two small helpers do that for you (`daima helpers` copies them into your folder):

- **Python — `daima_ckpt.py`**: `Checkpoint` saves your state atomically and loads it back on resume; `Items` records each finished item of a batch so none is done twice. Example: [`examples/batch-score`](examples/batch-score).
- **Shell — `daima-steps.sh`**: `step NAME cmd` runs a step once; `each NAME list cmd` runs a command per line and resumes mid-list. Example: [`examples/shell-pipeline`](examples/shell-pipeline).

Both examples are tested by cutting them off with SIGKILL, resuming, and comparing with an uninterrupted run; the batch example is also moved through a real warden handover.

Commands: `daima setup | run -- CMD | status | pull | take-back -- CMD | helpers`. Settings: `DAIMA_PASS_ENV=A,B` sends job settings to the Sprite; `DAIMA_TAKEOVER_MS` sets the grace period; `DISCORD_WEBHOOK_URL` sends notifications.

## How it uses Sprites

| Sprites feature | What Daima does with it |
|---|---|
| Persistent disk | Holds the workspace copy, the lease state and the timeline between naps |
| Services (restart always) and the public URL | The warden: laptop API behind its own secret, plus the public page |
| Wake on request, sleep when idle (idle timeout 2 min) | No job, no bill; the first heartbeat or page visit wakes it |
| Keep-awake lease (`sprite-env keep-awake`) | Held only while the Sprite runs your job, renewed every minute |
| Connectors (Box) | Results go to your Box folder without a Box token on the Sprite |

**Box status:** live. On Dec 31 a real power-cut handover finished on the Sprite and uploaded its results to the user's Box, in a folder named `Daima/<date-time>` (same answer as the uninterrupted run). Since Jan 1 every judge run on the live page does the same, into `Daima demo runs/<date-time>` (the first one checked, at 22:06 UTC, finished with the same answer). Every publish on the live Sprite, failures included, is in [`runs/box-2027-01-01.json`](runs/box-2027-01-01.json). The Sprite never holds a Box token: it asks the Sprites gateway, which needs a Box access policy for the Sprite set once in Fly's dashboard; until then results stay in the Sprite's outbox and the timeline says why.

## How Daima meets the Hack-mas rules

| Rule (fly.io/hackmas) | Where to check it |
|---|---|
| An agent that runs on Fly.io Sprites | The warden runs as a Sprites service on the live Sprite ([`src/warden/main.ts`](src/warden/main.ts), set up by [`src/cli.ts`](src/cli.ts) `setup`), watches the job and decides on its own when to take it over ([`src/lease.ts`](src/lease.ts)). Live at https://daima-daima-live-cao2h.sprites.app/ |
| Uses at least one Sprites connector | Box, through the Sprites connector gateway, with no Box token on the Sprite ([`src/warden/box.ts`](src/warden/box.ts), [`test/box.test.ts`](test/box.test.ts)). Evidence: [`runs/box-2027-01-01.json`](runs/box-2027-01-01.json); every judge run's last step on the live page names its Box folder |
| Built during Hack-mas (Dec 26 to Jan 1) | First commit `c026837` on Dec 28, 2026; all history is in this repo |
| Link to code, a demo, a short description | This repo, the live page above, and the first lines of this README |

## Originality

Daima was written from scratch for Hack-mas, starting Dec 28, 2026. It reuses no code from earlier projects. Its only dependencies are Node's standard library at run time and, for building and testing, TypeScript, esbuild, tsx and vitest (see [`package.json`](package.json)). The demo job, the Python and shell helpers and the examples are in this repo too.

## Limits

- Daima moves your files and restarts your command; it does not move a running process's memory. A job that never saves progress starts again from zero on the Sprite.
- Work a laptop does offline after the Sprite has taken over is thrown away when it is fenced.
- Up to one copy interval (10 s) of work is redone after a handover.
- Sprites are CPU only and run in one region (Virginia); large checkpoints take time to upload from Lagos; files over 90 MB are skipped.
- The job must run on the Sprite's image (Python 3 and Node are there; other dependencies are yours to install).
- The live page runs on Fly's free credit, which ends around January 4; if it is down, the numbers above and the run file still stand.

## Repo map

`src/lease.ts` (the lease, pure) · `src/warden/` (warden, judge demo, page, Box) · `src/laptop/` (agent, client) · `src/cli.ts` · `helpers/` · `examples/` · `runs/` · `test/` · [`docs/PRD.md`](docs/PRD.md) · [`docs/REVIEW.md`](docs/REVIEW.md) · [`docs/DECISIONS.md`](docs/DECISIONS.md) · [`docs/GAPS.md`](docs/GAPS.md) · [`docs/PRD-DELTA.md`](docs/PRD-DELTA.md)
