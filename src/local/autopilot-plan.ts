import type { RunRecord } from "./update-runs";

/** The hour and minute the autopilot's update is due each morning. */
export const DUE_HOUR = 6;
export const DUE_MINUTE = 30;

/** Why the pull was skipped. A skip is noted on the run record; it is not a failure. */
export type PullSkip = "not on main" | "local changes" | "diverged from origin/main" | "no network";

export type GitState = { branch: string; clean: boolean };

export type AutopilotStep = { step: "pull" } | { step: "skip-pull"; reason: PullSkip } | { step: "update" };

export type AutopilotPlan = { run: false; reason: string } | { run: true; steps: AutopilotStep[] };

/** The most recent 06:30 (local time) that is not after `now`. */
export function lastDueTime(now: Date): Date {
  const due = new Date(now);
  due.setHours(DUE_HOUR, DUE_MINUTE, 0, 0);
  if (due.getTime() > now.getTime()) due.setDate(due.getDate() - 1);
  return due;
}

/** A run that did what it set out to: no failed step. Papers left waiting (a quota) don't count against it. */
export const succeeded = (r: RunRecord): boolean => r.outcome !== "failed" && !r.failed;

/** Due when no successful run started since the most recent 06:30 that has passed. */
export function isDue(now: Date, runs: RunRecord[]): boolean {
  const since = lastDueTime(now).getTime();
  return !runs.some((r) => succeeded(r) && Date.parse(r.startedAt) >= since);
}

/** What one autopilot run does, from the clock, the earlier run records and the state of git. Pure. */
export function planAutopilot(input: { now: Date; runs: RunRecord[]; git: GitState }): AutopilotPlan {
  const { now, runs, git } = input;
  if (!isDue(now, runs)) return { run: false, reason: "already updated since 06:30" };
  const skip: PullSkip | undefined = git.branch !== "main" ? "not on main" : !git.clean ? "local changes" : undefined;
  return { run: true, steps: [skip ? { step: "skip-pull", reason: skip } : { step: "pull" }, { step: "update" }] };
}

/** After fetching origin/main: what the pull does. `ahead` and `behind` count commits against origin/main; `fetched` is false when fetch failed. */
export function planPull(input: { fetched: boolean; ahead: number; behind: number }): { status: "pulled" } | { status: "up-to-date" } | { status: "skipped"; reason: PullSkip } {
  const { fetched, ahead, behind } = input;
  if (!fetched) return { status: "skipped", reason: "no network" };
  if (behind === 0) return { status: "up-to-date" }; // local commits ahead of origin/main leave nothing to pull
  if (ahead > 0) return { status: "skipped", reason: "diverged from origin/main" };
  return { status: "pulled" };
}

/**
 * What an autopilot run does with the site. `built` is the code version of the live build, `code` that of the files now.
 * After a pull skipped for work in progress the files may be half done, so the site stays as it is. Comparing versions
 * rather than asking whether this pull brought something also covers an earlier run that was stopped or failed to build.
 * `servesLive` is false when the site still runs an older build, as after `npm run radar` by hand made a new one.
 */
export function planSite(input: { pull: RunRecord["pull"]; built: string | undefined; code: string; servesLive: boolean }): { action: "build" } | { action: "restart" | "none"; reason: string } {
  const { pull, built, code, servesLive } = input;
  if (!pull || pull.status === "skipped") return { action: "none", reason: `the pull was skipped${pull?.reason ? ` (${pull.reason})` : ""}` };
  if (code !== built) return { action: "build" };
  return servesLive ? { action: "none", reason: "the code did not change" } : { action: "restart", reason: "it was already built" };
}
