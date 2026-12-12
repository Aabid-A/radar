import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { latestRuns, LOGS_KEPT, logName, RECORDS_KEPT, startUpdateRun, writeRunRecord, type RunRecord } from "./update-runs";

const tmp = () => mkdtempSync(join(tmpdir(), "radar-runs-"));
const record = (i: number, over: Partial<RunRecord> = {}): RunRecord => ({
  startedAt: new Date(Date.UTC(2026, 11, 1, 6, 30) + i * 86_400_000).toISOString(),
  endedAt: new Date(Date.UTC(2026, 11, 1, 6, 40) + i * 86_400_000).toISOString(),
  outcome: "ok",
  lines: [`run ${i}`],
  waiting: 0,
  ...over,
});
const fakeStream = () => {
  const seen: string[] = [];
  return { seen, stream: { write: (chunk: string | Uint8Array) => (seen.push(String(chunk)), true) } };
};

describe("run records", () => {
  it("is empty before any update run", () => {
    expect(latestRuns(5, tmp())).toEqual([]);
  });

  it("writes records and reads the latest, newest first", () => {
    const dir = tmp();
    for (let i = 0; i < 3; i++) writeRunRecord(record(i), dir);
    writeRunRecord(record(3, { outcome: "partial", waiting: 12 }), dir);
    expect(latestRuns(1, dir)).toEqual([record(3, { outcome: "partial", waiting: 12 })]);
    expect(latestRuns(3, dir).map((r) => r.lines[0])).toEqual(["run 3", "run 2", "run 1"]);
  });

  it("keeps only the newest records", () => {
    const dir = tmp();
    for (let i = 0; i < RECORDS_KEPT + 5; i++) writeRunRecord(record(i), dir);
    const all = latestRuns(RECORDS_KEPT + 5, dir);
    expect(all).toHaveLength(RECORDS_KEPT);
    expect(all.at(-1)?.lines[0]).toBe("run 5");
  });

  it("reads a damaged record file as no runs rather than failing", () => {
    const dir = tmp();
    writeFileSync(join(dir, "update-runs.json"), "{not json");
    expect(latestRuns(1, dir)).toEqual([]);
    writeRunRecord(record(0), dir);
    expect(latestRuns(5, dir)).toHaveLength(1);
  });
});

describe("startUpdateRun", () => {
  it("copies the run's output to a log and writes the run record when it finishes", () => {
    const dir = tmp();
    const { seen, stream } = fakeStream();
    const times = [new Date("2026-12-12T06:30:00Z"), new Date("2026-12-12T06:41:00Z")];
    const run = startUpdateRun(dir, () => times.shift()!, [stream]);
    stream.write("Import...\n");
    stream.write(Buffer.from("Judge: 5 papers judged\n"));
    const rec = run.finish({ outcome: "partial", lines: ["Judge: 5 papers judged, 7 wait for the next update"], waiting: 7 });
    stream.write("after the run\n");

    expect(seen).toEqual(["Import...\n", "Judge: 5 papers judged\n", "after the run\n"]);
    expect(rec).toEqual({
      startedAt: "2026-12-12T06:30:00.000Z",
      endedAt: "2026-12-12T06:41:00.000Z",
      outcome: "partial",
      lines: ["Judge: 5 papers judged, 7 wait for the next update"],
      waiting: 7,
      log: "update-2026-12-12T06-30-00-000Z.log",
    });
    expect(readFileSync(join(dir, "logs", rec.log!), "utf8")).toBe("Import...\nJudge: 5 papers judged\n");
    expect(latestRuns(1, dir)).toEqual([rec]);
  });

  it("keeps the newest 14 logs: the 15th removes the oldest", () => {
    const dir = tmp();
    const day = (i: number) => new Date(Date.UTC(2026, 11, 1 + i, 6, 30));
    for (let i = 0; i < LOGS_KEPT; i++) startUpdateRun(dir, () => day(i), []).finish({ outcome: "ok", lines: [], waiting: 0 });
    expect(readdirSync(join(dir, "logs"))).toHaveLength(LOGS_KEPT);
    startUpdateRun(dir, () => day(LOGS_KEPT), []).finish({ outcome: "ok", lines: [], waiting: 0 });
    const logs = readdirSync(join(dir, "logs"));
    expect(logs).toHaveLength(LOGS_KEPT);
    expect(existsSync(join(dir, "logs", logName(day(0))))).toBe(false);
    expect(logs).toContain(logName(day(1)));
    expect(logs).toContain(logName(day(LOGS_KEPT)));
  });
});
