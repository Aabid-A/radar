import { constants } from "node:os";
import type { RunRecord } from "@/local/update-runs";
import { INTERRUPTED, updateOutcome } from "./update";

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Ctrl+C or a stop signal (logging out of the Mac sends one) ends the process without running any `finally`.
 * Until the returned function is called, a stop signal instead calls `finish` with a failed, "interrupted" run,
 * calls `release`, and exits. The handlers stay on throughout: npm passes signals on, so one Ctrl+C can arrive twice.
 * These scripts run as `node --import tsx`, not `tsx`: the tsx command kills a script that is slow to answer a signal.
 */
export function recordIfStopped(finish: (r: Pick<RunRecord, "outcome" | "lines" | "waiting" | "failed">) => RunRecord, release: () => void): () => void {
  const onSignal = (signal: NodeJS.Signals) => {
    try {
      const { lines, waiting, failed } = INTERRUPTED;
      console.error(lines[0]);
      const record = finish({ outcome: updateOutcome(INTERRUPTED), lines, waiting, failed });
      console.log(`Run recorded (${record.outcome}); log in data/logs/${record.log}.`);
    } catch (e) {
      console.error(`The run record could not be written: ${e instanceof Error ? e.message : "unknown error"}`);
    } finally {
      release();
      process.exit(128 + constants.signals[signal]);
    }
  };
  for (const signal of STOP_SIGNALS) process.on(signal, onSignal);
  return () => {
    for (const signal of STOP_SIGNALS) process.off(signal, onSignal);
  };
}
