import { homedir } from "node:os";
import { isPersonal } from "@/config/mode";
import { pullFastForward, readGitState } from "@/local/autopilot-git";
import { planAutopilot } from "@/local/autopilot-plan";
import { loadLocalEnv } from "@/local/env";
import { failureMessage, notify } from "@/local/notify";
import { trimAgentLogs } from "@/local/schedule";
import { takeUpdateLock } from "@/local/update-lock";
import { latestRuns, RECORDS_KEPT, startUpdateRun, type RunRecord } from "@/local/update-runs";
import { runLocalUpdate } from "./local-update";
import { recordIfStopped } from "./stop-signals";
import { failedResult, updateOutcome, type UpdateResult } from "./update";

// `npm run autopilot`: one autopilot run. Updates only when due (no successful run since the most
// recent 06:30), pulls first as a fast-forward on a clean `main`, runs the update, records the run,
// and shows a Mac notification only when something failed. Takes the same lock as `npm run update`.
const db = loadLocalEnv();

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
    const { lines, waiting, failed } = result;
    record = run.finish({ outcome: updateOutcome(result), lines, waiting, ...(failed && { failed }), ...(pull && { pull }) });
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
