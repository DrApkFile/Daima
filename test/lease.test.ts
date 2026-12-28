import { describe, expect, it } from "vitest";
import { decide, INITIAL, type Config, type Event, type LeaseState, type Action } from "../src/lease.js";

const cfg: Config = { takeoverAfterMs: 30_000, maxRestarts: 2 };
const run = (events: Event[], from: LeaseState = INITIAL) => {
  let s = from;
  const actions: Action[] = [];
  for (const e of events) {
    const step = decide(s, e, cfg);
    s = step.state;
    actions.push(...step.actions);
  }
  return { s, actions };
};

describe("the Sprite takes over only when the laptop goes quiet", () => {
  it("does nothing while beats keep coming", () => {
    const { s, actions } = run([{ kind: "start", now: 0 }, { kind: "beat", epoch: 1, at: 10_000 }, { kind: "tick", now: 35_000 }]);
    expect(s.owner).toBe("laptop");
    expect(actions.some((a) => a.kind === "start_job")).toBe(false);
  });

  it("takes over after the timeout, bumps the epoch and resumes from the committed checkpoint", () => {
    const { s, actions } = run([{ kind: "start", now: 0 }, { kind: "commit", epoch: 1, seq: 7 }, { kind: "tick", now: 31_000 }]);
    expect(s).toMatchObject({ owner: "sprite", epoch: 2, takeoverAt: 31_000 });
    expect(actions).toContainEqual({ kind: "start_job", resume: true, epoch: 2 });
    expect(actions).toContainEqual({ kind: "keep_awake" });
  });

  it("starts fresh, not resumed, when nothing was ever committed", () => {
    const { actions } = run([{ kind: "start", now: 0 }, { kind: "tick", now: 40_000 }]);
    expect(actions).toContainEqual({ kind: "start_job", resume: false, epoch: 2 });
  });

  it("takes over once, not on every later tick", () => {
    const { actions } = run([{ kind: "start", now: 0 }, { kind: "tick", now: 40_000 }, { kind: "tick", now: 50_000 }, { kind: "tick", now: 90_000 }]);
    expect(actions.filter((a) => a.kind === "start_job")).toHaveLength(1);
  });

  it("ignores a beat clock that goes backwards", () => {
    const { s } = run([{ kind: "start", now: 0 }, { kind: "beat", epoch: 1, at: 20_000 }, { kind: "beat", epoch: 1, at: 5_000 }]);
    expect(s.lastBeatAt).toBe(20_000);
  });
});

describe("a laptop that comes back late is fenced out", () => {
  const afterTakeover = run([{ kind: "start", now: 0 }, { kind: "commit", epoch: 1, seq: 3 }, { kind: "tick", now: 31_000 }]).s;

  it("rejects its beats and tells it the Sprite has the job", () => {
    expect(decide(afterTakeover, { kind: "beat", epoch: 1, at: 32_000 }, cfg).reply).toEqual({ kind: "fenced", epoch: 2, owner: "sprite" });
  });

  it("rejects its stale checkpoint so it can't overwrite newer work", () => {
    const step = decide(afterTakeover, { kind: "commit", epoch: 1, seq: 99 }, cfg);
    expect(step.reply?.kind).toBe("fenced");
    expect(step.state.committedSeq).toBe(3);
    expect(step.actions).toEqual([]);
  });

  it("rejects take-back with an old epoch, accepts it with the current one", () => {
    expect(decide(afterTakeover, { kind: "take_back", epoch: 1, now: 40_000 }, cfg).reply?.kind).toBe("fenced");
    const ok = decide(afterTakeover, { kind: "take_back", epoch: 2, now: 40_000 }, cfg);
    expect(ok.state).toMatchObject({ owner: "laptop", epoch: 3 });
    expect(ok.actions).toContainEqual({ kind: "stop_job" });
  });
});

describe("checkpoints only move forward", () => {
  it("ignores an older or repeated sequence", () => {
    const { s, actions } = run([{ kind: "start", now: 0 }, { kind: "commit", epoch: 1, seq: 5 }, { kind: "commit", epoch: 1, seq: 4 }, { kind: "commit", epoch: 1, seq: 5 }]);
    expect(s.committedSeq).toBe(5);
    expect(actions.filter((a) => a.kind === "apply_commit")).toHaveLength(1);
  });
  it("accepts the Sprite's own commits after takeover", () => {
    const { s } = run([{ kind: "start", now: 0 }, { kind: "tick", now: 31_000 }, { kind: "commit", epoch: 2, seq: 1 }]);
    expect(s.committedSeq).toBe(1);
  });
});

describe("the job's exit on the Sprite", () => {
  const taken = run([{ kind: "start", now: 0 }, { kind: "tick", now: 31_000 }]).s;
  it("publishes results and lets the Sprite sleep when it finishes", () => {
    const step = decide(taken, { kind: "job_exited", code: 0, now: 60_000 }, cfg);
    expect(step.state.owner).toBe("done");
    expect(step.actions.map((a) => a.kind)).toEqual(["publish_results", "release_awake", "notify"]);
  });
  it("restarts a crash from the checkpoint, then gives up after the limit", () => {
    const { s, actions } = run([1, 1, 1].map((code) => ({ kind: "job_exited" as const, code, now: 60_000 })), taken);
    expect(actions.filter((a) => a.kind === "start_job")).toHaveLength(2);
    expect(s.owner).toBe("failed");
  });
  it("ignores an exit report when the Sprite isn't running the job", () => {
    expect(decide(INITIAL, { kind: "job_exited", code: 0, now: 1 }, cfg).state).toBe(INITIAL);
  });
});

describe("a job that finishes on the laptop", () => {
  it("stops the watch so the quiet afterwards is not a takeover", () => {
    const { s, actions } = run([{ kind: "start", now: 0 }, { kind: "laptop_done", epoch: 1, code: 0 }, { kind: "tick", now: 999_000 }]);
    expect(s.owner).toBe("done");
    expect(actions.some((a) => a.kind === "start_job")).toBe(false);
  });
  it("is refused from a fenced laptop", () => {
    const taken = run([{ kind: "start", now: 0 }, { kind: "tick", now: 40_000 }]).s;
    expect(decide(taken, { kind: "laptop_done", epoch: 1, code: 0 }, cfg).reply?.kind).toBe("fenced");
  });
});

describe("safety under any order of events", () => {
  it("never has the laptop and the Sprite both told to run, over 2,000 random event sequences", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let trial = 0; trial < 2000; trial++) {
      let s = decide(INITIAL, { kind: "start", now: 0 }, cfg).state;
      let now = 0;
      let laptopEpoch = 1;
      let spriteRunning = false;
      for (let i = 0; i < 40; i++) {
        now += Math.floor(rand() * 20_000);
        const r = rand();
        const e: Event =
          r < 0.3 ? { kind: "beat", epoch: laptopEpoch, at: now - Math.floor(rand() * 5000) }
          : r < 0.5 ? { kind: "tick", now }
          : r < 0.65 ? { kind: "commit", epoch: rand() < 0.5 ? laptopEpoch : s.epoch, seq: Math.floor(rand() * 50) }
          : r < 0.8 ? { kind: "take_back", epoch: rand() < 0.5 ? s.epoch : laptopEpoch, now }
          : r < 0.85 ? { kind: "laptop_done", epoch: laptopEpoch, code: rand() < 0.5 ? 0 : 2 }
          : { kind: "job_exited", code: rand() < 0.5 ? 0 : 1, now };
        const before = s.epoch;
        const step = decide(s, e, cfg);
        expect(step.state.epoch).toBeGreaterThanOrEqual(before);
        for (const a of step.actions) {
          if (a.kind === "start_job") spriteRunning = true;
          if (a.kind === "stop_job") spriteRunning = false;
        }
        if (step.reply?.kind === "ok" && e.kind === "take_back") laptopEpoch = step.reply.epoch;
        s = step.state;
        if (s.owner === "done" || s.owner === "failed") spriteRunning = false;
        // The invariant: if the warden thinks the laptop owns the job, the Sprite is not running it.
        if (s.owner === "laptop") expect(spriteRunning).toBe(false);
        // And a laptop beating with an old epoch is never told "ok".
        if (e.kind === "beat" && e.epoch !== s.epoch) expect(step.reply?.kind).toBe("fenced");
      }
    }
  });
});
