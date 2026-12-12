import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";

/** Where a laptop Radar keeps its run records, logs and lock (next to data/radar.db). */
export const DATA_DIR = "data";
/** Run logs kept in data/logs/; older ones are removed. */
export const LOGS_KEPT = 14;
/** Run records kept in the run record file; plenty for the status line and the status command. */
export const RECORDS_KEPT = 100;

export type RunOutcome = "ok" | "partial" | "failed";

/**
 * One update run, scheduled or manual. `pull` and `build` are filled in by the laptop autopilot
 * (a manual `npm run update` neither pulls nor builds).
 */
export type RunRecord = {
  startedAt: string;
  endedAt: string;
  outcome: RunOutcome;
  /** The update's summary lines, as printed after "Done.". */
  lines: string[];
  /** Papers left for the next update (a partial run). */
  waiting: number;
  /** The first step that failed and why, in one line of at most 120 characters (a failed run). */
  failed?: { step: string; reason: string };
  /** The run's log file in data/logs/. */
  log?: string;
  pull?: { status: "pulled" | "up-to-date" | "skipped"; reason?: string };
  build?: { status: "ok" | "failed" | "skipped"; reason?: string };
};

const recordsFile = (dir: string) => join(dir, "update-runs.json");
const logsDir = (dir: string) => join(dir, "logs");

const isRecord = (r: unknown): r is RunRecord =>
  typeof r === "object" &&
  r !== null &&
  typeof (r as RunRecord).startedAt === "string" &&
  ["ok", "partial", "failed"].includes((r as RunRecord).outcome) &&
  Array.isArray((r as RunRecord).lines);

function readRecords(dir: string): RunRecord[] {
  const file = recordsFile(dir);
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
}

/** Add one run record, keeping the newest RECORDS_KEPT. Written to a temporary file and renamed, so a reader never sees half a file. */
export function writeRunRecord(record: RunRecord, dir = DATA_DIR): void {
  mkdirSync(dir, { recursive: true });
  const records = [...readRecords(dir), record].slice(-RECORDS_KEPT);
  const tmp = `${recordsFile(dir)}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(records, null, 2)}\n`);
    renameSync(tmp, recordsFile(dir));
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** The latest `n` run records, newest first. Empty when no update has run yet. */
export function latestRuns(n = 1, dir = DATA_DIR): RunRecord[] {
  return readRecords(dir).slice(-n).reverse();
}

/** A log file name that sorts by start time. */
export const logName = (startedAt: Date) => `update-${startedAt.toISOString().replace(/[:.]/g, "-")}.log`;

/** Remove all but the newest `keep` run logs. */
export function pruneLogs(dir = DATA_DIR, keep = LOGS_KEPT): void {
  const logs = logsDir(dir);
  if (!existsSync(logs)) return;
  const names = readdirSync(logs)
    .filter((f) => f.startsWith("update-") && f.endsWith(".log"))
    .sort();
  for (const old of names.slice(0, Math.max(0, names.length - keep))) rmSync(join(logs, old), { force: true });
}

type Writable = { write: (chunk: string | Uint8Array, ...rest: never[]) => boolean };

/**
 * Start an update run: everything written to stdout and stderr from now on is also saved to
 * a new log in data/logs/ (the oldest logs beyond LOGS_KEPT are removed). `finish` stops the
 * copy and writes the run record.
 */
export function startUpdateRun(
  dir = DATA_DIR,
  now: () => Date = () => new Date(),
  streams: Writable[] = [process.stdout, process.stderr],
): { log: string; finish: (r: Pick<RunRecord, "outcome" | "lines" | "waiting" | "failed" | "pull" | "build">) => RunRecord } {
  const startedAt = now();
  const log = logName(startedAt);
  mkdirSync(logsDir(dir), { recursive: true });
  const fd = openSync(join(logsDir(dir), log), "a");
  pruneLogs(dir);
  const restore = streams.map((s) => {
    const original = s.write;
    s.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
      try {
        if (typeof chunk === "string") writeSync(fd, chunk);
        else writeSync(fd, chunk);
      } catch {
        // A full disk must not stop the update; the terminal still shows everything.
      }
      return original.call(s, chunk, ...rest);
    }) as Writable["write"];
    return () => (s.write = original);
  });
  return {
    log,
    finish: (r) => {
      restore.forEach((r) => r());
      closeSync(fd);
      const record: RunRecord = { startedAt: startedAt.toISOString(), endedAt: now().toISOString(), ...r, log };
      writeRunRecord(record, dir);
      return record;
    },
  };
}
