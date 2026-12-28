# Daima

**When the light goes, your running job moves to a Fly.io Sprite and keeps going.**

![CI](https://github.com/DrApkFile/daima/actions/workflows/ci.yml/badge.svg)

*Daima* is Swahili for "always". Built for Fly.io Hack-mas.

## The problem

In Lagos the power cuts out with no warning. Nigeria's national grid collapsed 12 times in 2024 ([ThisDay](https://www.thisdaylive.com/2024/12/12/national-power-grid-collapses-again-12th-time-this-year-alone/)). When it goes, the laptop dies, and the four-hour training run, the long scrape or the overnight test dies with it. You start again from zero, or from whatever you remembered to save.

## What Daima does

```
daima run -- python train.py
```

- Your job runs on your laptop as usual. Daima sends a heartbeat to your Sprite every few seconds and copies each new checkpoint there.
- When the heartbeats stop, because the battery died or the light went, the Sprite waits out a short grace period, then starts the job itself from the last checkpoint.
- It holds itself awake only while it works, and sleeps once the job is done, so you pay for compute only while the job runs.
- When your laptop comes back, `daima pull` brings the results home, or `daima take-back -- python train.py` moves the job back and carries on locally.

## Why it can be trusted

- **Never two copies of the job.** Every handover bumps an epoch number. A laptop that wakes up late carries the old epoch, so its heartbeats and checkpoints are refused ("fenced"), and it stops its own copy at once. This is tested against 2,000 random event orders.
- **Same answer as an uninterrupted run.** The test suite cuts a real training job off partway, lets the stand-in finish it, and checks that the final weights match a run that was never interrupted, byte for byte.
- **Checkpoints only move forward,** and each one is checked against its hash before it replaces anything.
- **The Sprite keeps its own state on disk,** so if it sleeps or restarts mid-job, it picks the job back up.

## How it uses Sprites

| Sprites feature | What Daima does with it |
|---|---|
| Persistent disk | Holds the workspace copy and the warden's state between naps |
| Services with their own URL | The warden (private) and a read-only timeline page (public) |
| Keep-awake lease (`sprite-env keep-awake`) | Held only while the Sprite runs your job |
| Sleep when idle | No job, no bill |
| Connectors | Results go to your Box folder, so you can check them from your phone while the laptop is dead (in progress) |

## Try it

```
npm ci && npm run build
export SPRITES_TOKEN=fm2_...   SPRITES_ORG=your-org
cd examples/train
node ../../dist/cli.js setup
node ../../dist/cli.js run -- python3 train.py
# pull the plug, then watch the timeline page
```

## Writing a job Daima can move

Any job that saves its progress and can resume from it works. Daima sets `DAIMA_RESUME=1` when it restarts a job from a checkpoint. `examples/train/train.py` shows the pattern: save atomically (write a temp file, then rename), resume from the file when told to, and stay deterministic if you want identical results.

## Limits

- Daima moves your files and restarts your command. It does not move a running process's memory, so a job that never saves progress starts over on the Sprite.
- Sprites 2 runs in one region (Virginia), so very large checkpoints take a while to upload from Lagos.
- Files over 90 MB are skipped.
