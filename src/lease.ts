// The warden's decisions, as a pure function. No clocks, no network, no files: every input is an event,
// every output is a new state plus actions for the shell around it to carry out. This is where
// "never two copies of the job" is decided, so it is small and tested hard.

export type Owner = "none" | "laptop" | "sprite" | "done" | "failed";

export interface LeaseState {
  readonly owner: Owner;
  /** Bumped on every handover. A laptop holding an older epoch is fenced out. */
  readonly epoch: number;
  readonly lastBeatAt: number | null;
  /** Highest checkpoint sequence committed to the Sprite's copy of the workspace. */
  readonly committedSeq: number;
  readonly restarts: number;
  readonly takeoverAt: number | null;
}

export interface Config {
  /** How long without a heartbeat before the Sprite takes the job. */
  readonly takeoverAfterMs: number;
  readonly maxRestarts: number;
}

export type Event =
  | { readonly kind: "beat"; readonly epoch: number; readonly at: number }
  | { readonly kind: "commit"; readonly epoch: number; readonly seq: number }
  | { readonly kind: "tick"; readonly now: number }
  | { readonly kind: "job_exited"; readonly code: number; readonly now: number }
  | { readonly kind: "take_back"; readonly epoch: number; readonly now: number }
  | { readonly kind: "start"; readonly now: number }
  | { readonly kind: "laptop_done"; readonly epoch: number; readonly code: number };

export type Action =
  | { readonly kind: "start_job"; readonly resume: boolean; readonly epoch: number }
  | { readonly kind: "stop_job" }
  | { readonly kind: "keep_awake" }
  | { readonly kind: "release_awake" }
  | { readonly kind: "notify"; readonly message: string }
  | { readonly kind: "publish_results" }
  | { readonly kind: "apply_commit"; readonly epoch: number; readonly seq: number };

/** What the warden tells the laptop after a beat or a commit. */
export type Reply =
  | { readonly kind: "ok"; readonly epoch: number }
  | { readonly kind: "fenced"; readonly epoch: number; readonly owner: Owner };

export interface Step {
  readonly state: LeaseState;
  readonly actions: readonly Action[];
  readonly reply?: Reply;
}

export const INITIAL: LeaseState = { owner: "none", epoch: 0, lastBeatAt: null, committedSeq: 0, restarts: 0, takeoverAt: null };

export function decide(s: LeaseState, e: Event, cfg: Config): Step {
  switch (e.kind) {
    case "start":
      // The laptop registered a new job: it owns epoch 1.
      return { state: { ...INITIAL, owner: "laptop", epoch: 1, lastBeatAt: e.now }, actions: [{ kind: "notify", message: "Daima is watching this job." }], reply: { kind: "ok", epoch: 1 } };

    case "beat": {
      if (s.owner !== "laptop" || e.epoch !== s.epoch) return { state: s, actions: [], reply: { kind: "fenced", epoch: s.epoch, owner: s.owner } };
      // Beats arrive out of order on a bad network; never move the clock backwards.
      const lastBeatAt = s.lastBeatAt === null ? e.at : Math.max(s.lastBeatAt, e.at);
      return { state: { ...s, lastBeatAt }, actions: [], reply: { kind: "ok", epoch: s.epoch } };
    }

    case "commit": {
      // Only the current owner's epoch may change the Sprite's copy, and checkpoints only move forward.
      if (e.epoch !== s.epoch || (s.owner !== "laptop" && s.owner !== "sprite")) return { state: s, actions: [], reply: { kind: "fenced", epoch: s.epoch, owner: s.owner } };
      if (e.seq <= s.committedSeq) return { state: s, actions: [], reply: { kind: "ok", epoch: s.epoch } };
      return { state: { ...s, committedSeq: e.seq }, actions: [{ kind: "apply_commit", epoch: e.epoch, seq: e.seq }], reply: { kind: "ok", epoch: s.epoch } };
    }

    case "tick": {
      if (s.owner !== "laptop" || s.lastBeatAt === null) return { state: s, actions: [] };
      if (e.now - s.lastBeatAt < cfg.takeoverAfterMs) return { state: s, actions: [] };
      const epoch = s.epoch + 1;
      const secs = Math.round((e.now - s.lastBeatAt) / 1000);
      return {
        state: { ...s, owner: "sprite", epoch, takeoverAt: e.now },
        actions: [
          { kind: "keep_awake" },
          { kind: "start_job", resume: s.committedSeq > 0, epoch },
          { kind: "notify", message: `Your laptop went quiet ${secs}s ago. The Sprite took over from checkpoint ${s.committedSeq}.` },
        ],
      };
    }

    case "job_exited": {
      if (s.owner !== "sprite") return { state: s, actions: [] };
      if (e.code === 0) {
        return {
          state: { ...s, owner: "done" },
          actions: [{ kind: "publish_results" }, { kind: "release_awake" }, { kind: "notify", message: "Your job finished on the Sprite. Results are saved." }],
        };
      }
      if (s.restarts < cfg.maxRestarts) {
        return { state: { ...s, restarts: s.restarts + 1 }, actions: [{ kind: "start_job", resume: true, epoch: s.epoch }] };
      }
      return { state: { ...s, owner: "failed" }, actions: [{ kind: "release_awake" }, { kind: "notify", message: `Your job stopped with code ${e.code} and kept failing on the Sprite. Nothing was lost: the last checkpoint is saved.` }] };
    }

    case "laptop_done": {
      // The laptop finished the job itself: stop watching, or the silence after it would look like a power cut.
      if (s.owner !== "laptop" || e.epoch !== s.epoch) return { state: s, actions: [], reply: { kind: "fenced", epoch: s.epoch, owner: s.owner } };
      if (e.code !== 0) return { state: { ...s, owner: "failed" }, actions: [{ kind: "notify", message: `Your job stopped on the laptop with code ${e.code}. Daima stopped watching it.` }], reply: { kind: "ok", epoch: s.epoch } };
      return { state: { ...s, owner: "done" }, actions: [{ kind: "publish_results" }, { kind: "notify", message: "Your job finished on the laptop. Results are saved." }], reply: { kind: "ok", epoch: s.epoch } };
    }

    case "take_back": {
      // The laptop is back and asks for the job. It must know the current epoch, so a stale laptop can't grab it.
      if (s.owner !== "sprite" || e.epoch !== s.epoch) return { state: s, actions: [], reply: { kind: "fenced", epoch: s.epoch, owner: s.owner } };
      const epoch = s.epoch + 1;
      return {
        state: { ...s, owner: "laptop", epoch, lastBeatAt: e.now, restarts: 0 },
        actions: [{ kind: "stop_job" }, { kind: "release_awake" }, { kind: "notify", message: "Your laptop took the job back." }],
        reply: { kind: "ok", epoch },
      };
    }
  }
}
