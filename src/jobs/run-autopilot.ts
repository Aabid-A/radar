import { homedir } from "node:os";
import { isPersonal } from "@/config/mode";
import { pullFastForward, readGitState } from "@/local/autopilot-git";
import { planAutopilot, planSite } from "@/local/autopilot-plan";
import { loadLocalEnv } from "@/local/env";
import { failureMessage, notify } from "@/local/notify";
import { restartSite, trimAgentLogs } from "@/local/schedule";
import { agentServesLive, codeVersion, liveBuild, refreshSite } from "@/local/site-build";
import { takeUpdateLock } from "@/local/update-lock";
import { latestRuns, RECORDS_KEPT, startUpdateRun, type RunRecord } from "@/local/update-runs";
import { runLocalUpdate } from "./local-update";
import { recordIfStopped } from "./stop-signals";
import { failedResult, updateOutcome, type UpdateResult } from "./update";

// `npm run autopilot`: one autopilot run. Updates only when due (no successful run since the most
// recent 06:30), pulls first as a fast-forward on a clean `main`, runs the update, rebuilds
// and restarts the site if the code changed, records the run, and shows a Mac notification only when something failed. Takes the same lock as `npm run update`.
const db = loadLocalEnv();
const BUILD_FAILED = "the new code did not build, so the site still runs the old one";

if (!isPersonal()) {
  console.error("The autopilot runs on your own laptop only (personal mode); it won't run in hosted mode.");
  process.exitCode = 1;
} else {
  trimAgentLogs(homedir());
  const git = readGitState();
  const plan = planAutopilot({ now: new Date(), runs: latestRuns(RECORDS_KEPT), git });
  if (!plan.run) {
    console.log(`Nothing to do: ${plan.reason}.`);
  } else {
    const lock = takeUpdateLock();
    if (!lock.taken) {
      console.log(`An update is already running (started ${new Date(lock.holder.startedAt).toLocaleString()}).`);
    } else {
      try {
        process.exitCode = (await autopilotRun(plan.steps, lock.release)) ? 0 : 1;
      } finally {
        lock.release();
      }
    }
  }
}

async function autopilotRun(steps: Extract<ReturnType<typeof planAutopilot>, { run: true }>["steps"], release: () => void): Promise<boolean> {
  let result: UpdateResult = failedResult("Update", new Error("the update did not finish"));
  let record: RunRecord | undefined;
  let pull: RunRecord["pull"];
  let build: RunRecord["build"];
  const run = startUpdateRun();
  // No notification for a stopped run: the owner stopped it or is logging out. The next one is still due.
  const stopWatching = recordIfStopped((r) => run.finish({ ...r, ...(pull && { pull }) }), release);
  try {
    for (const s of steps) {
      if (s.step === "skip-pull") pull = { status: "skipped", reason: s.reason };
      else if (s.step === "pull") pull = await pullFastForward();
      else {
        console.log(pull ? `Pull: ${pull.status}${pull.reason ? ` (${pull.reason})` : ""}.` : "");
        result = await runLocalUpdate(db);
      }
    }
    build = await rebuildSite(pull);
    if (build.status === "failed") result = { ...result, ok: false, failed: result.failed ?? { step: "Build", reason: BUILD_FAILED } };
    const { lines, waiting, failed } = result;
    record = run.finish({ outcome: updateOutcome(result), lines, waiting, ...(failed && { failed }), ...(pull && { pull }), build });
  } catch (e) {
    result = failedResult("Update", e);
    console.error(result.lines[0]);
    record = run.finish({ outcome: "failed", lines: result.lines, waiting: 0, ...(result.failed && { failed: result.failed }), ...(pull && { pull }) });
  }
  stopWatching();
  console.log(`Run recorded (${record.outcome}); log in data/logs/${record.log}.`);
  if (record.outcome === "failed" || record.failed) notify("Radar update failed", failureMessage(record.failed, record.log));
  return result.ok;
}

/** Bring the site up to date with the code, and restart it if it serves an older build. A failed build leaves it as it is. */
async function rebuildSite(pull: RunRecord["pull"]): Promise<NonNullable<RunRecord["build"]>> {
  const plan = planSite({ pull, built: liveBuild()?.version, code: codeVersion(), servesLive: agentServesLive() });
  if (plan.action === "none") return { status: "skipped", reason: plan.reason };
  if (plan.action === "restart") {
    restart();
    return { status: "skipped", reason: plan.reason };
  }
  const { status } = await refreshSite().catch((e: unknown) => {
    // The update itself worked, so its result is kept.
    console.error(`The build failed: ${e instanceof Error ? e.message : "unknown error"}.`);
    return { status: "failed" as const };
  });
  if (status === "failed") return { status, reason: BUILD_FAILED };
  // "skipped" when the site was starting and built this code itself meanwhile. Then it already serves it.
  if (!agentServesLive()) restart();
  return status === "ok" ? { status } : { status, reason: "the site had just built it" };
}

function restart(): void {
  const site = restartSite();
  if (site === "restarted") console.log("The site was restarted on the new build.");
  else if (site === "off") console.log("The new build is ready. If `npm run radar` is running, restart it to see it.");
  else console.log("The new build is ready, but the site could not be restarted. The next update tries again.");
}
