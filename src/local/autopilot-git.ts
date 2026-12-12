import { execFile, execFileSync } from "node:child_process";
import { planPull, type GitState, type PullSkip } from "./autopilot-plan";
import type { RunRecord } from "./update-runs";

type Git = (...args: string[]) => string;

const realGit: Git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }).trim();

/**
 * Fetch origin/main without blocking, so a stop signal during a slow fetch is still handled. The fetch is stopped if
 * the run exits first. The quick local commands stay synchronous: a stop then waits for them, and never cuts a merge short.
 */
const realFetch = () =>
  new Promise<void>((done, fail) => {
    const stop = () => child.kill();
    const child = execFile("git", ["fetch", "origin", "main"], { timeout: 120_000 }, (e) => {
      process.off("exit", stop);
      if (e) fail(e);
      else done();
    });
    process.once("exit", stop);
  });

/** The branch and whether the working tree is clean (untracked files count as changes). */
export function readGitState(git: Git = realGit): GitState {
  return { branch: git("rev-parse", "--abbrev-ref", "HEAD"), clean: git("status", "--porcelain") === "" };
}

/** Fetch origin/main and fast-forward to it when that is safe. Never merges, rebases or resets. Call only on a clean `main`. */
export async function pullFastForward(git: Git = realGit, fetch: () => Promise<void> = realFetch): Promise<NonNullable<RunRecord["pull"]>> {
  let fetched = true;
  try {
    await fetch();
  } catch {
    fetched = false;
  }
  let ahead = 0;
  let behind = 0;
  if (fetched) {
    try {
      [ahead = 0, behind = 0] = git("rev-list", "--left-right", "--count", "HEAD...origin/main").split(/\s+/).map(Number);
    } catch {
      fetched = false;
    }
  }
  const plan = planPull({ fetched, ahead, behind });
  if (plan.status !== "pulled") return plan;
  try {
    git("merge", "--ff-only", "origin/main");
    return { status: "pulled" };
  } catch {
    return { status: "skipped", reason: "diverged from origin/main" satisfies PullSkip };
  }
}
