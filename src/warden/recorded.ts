// The measured remote-laptop handovers, baked into the page from the run file in runs/ (never typed by hand).
import live from "../../runs/live-2026-12-30.json" with { type: "json" };

export interface Recorded {
  readonly file: string;
  readonly when: string;
  readonly commit: string;
  readonly workflowRun: string | null;
  readonly runs: number;
  readonly identical: number;
  readonly takeoverAfterMs: number;
  readonly silenceMs: { readonly p50: number | null; readonly p95: number | null };
  readonly stepsRedoneMax: number | null;
  readonly spriteSecondsP50: number | null;
}

export const RECORDED: Recorded = {
  file: "runs/live-2026-12-30.json",
  when: live.when,
  commit: live.manifest.commit.slice(0, 7),
  workflowRun: live.manifest.workflowRun,
  runs: live.summary.runs,
  identical: live.summary.identical,
  takeoverAfterMs: live.manifest.takeoverAfterMs,
  silenceMs: live.summary.silenceMs,
  stepsRedoneMax: live.summary.stepsRedone.max,
  spriteSecondsP50: live.summary.spriteSecondsPerHandover.p50,
};
