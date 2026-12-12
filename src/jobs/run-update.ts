import { loadLocalEnv } from "@/local/env";
import { takeUpdateLock } from "@/local/update-lock";
import { startUpdateRun } from "@/local/update-runs";
import { runLocalUpdate } from "./local-update";
import { recordIfStopped } from "./stop-signals";
import { failedResult, updateOutcome, type UpdateResult } from "./update";

// `npm run update`: fetch, judge and enrich new papers for a laptop Radar. API keys are read, never logged.
// Each update run takes the update lock, saves its output to data/logs/ and writes a run record.
const db = loadLocalEnv();

const lock = takeUpdateLock();
if (!lock.taken) {
  const { pid, startedAt } = lock.holder;
  console.log(`An update is already running (started ${new Date(startedAt).toLocaleString()}${pid ? `, process ${pid}` : ""}).`);
} else {
  let result: UpdateResult = failedResult("Update", new Error("the update did not finish"));
  try {
    const run = startUpdateRun();
    const stopWatching = recordIfStopped(run.finish, lock.release);
    try {
      result = await runLocalUpdate(db);
    } catch (e) {
      result = failedResult("Update", e);
      console.error(result.lines[0]);
    } finally {
      const { lines, waiting, failed } = result;
      const record = run.finish({ outcome: updateOutcome(result), lines, waiting, ...(failed && { failed }) });
      stopWatching();
      console.log(`Run recorded (${record.outcome}); log in data/logs/${record.log}.`);
    }
  } finally {
    lock.release();
  }
  process.exitCode = result.ok ? 0 : 1;
}
