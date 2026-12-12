import { describe, expect, it } from "vitest";
import { JUDGE_CONFIG } from "@/config/industries";
import { isDue, succeeded } from "@/local/autopilot-plan";
import type { RunRecord } from "@/local/update-runs";
import { formatStatus, formatUpdated } from "./updated";

const now = new Date("2026-12-12T12:00:00Z");

describe("formatUpdated", () => {
  it("says today, yesterday or the date, with the time", () => {
    expect(formatUpdated("2026-12-12T06:31:00Z", now, "UTC")).toBe("Updated today at 06:31");
    expect(formatUpdated("2026-12-11T22:05:00Z", now, "UTC")).toBe("Updated yesterday at 22:05");
    expect(formatUpdated("2026-12-09T06:31:00Z", now, "UTC")).toBe("Updated 9 December at 06:31");
  });

  it("uses the reader's time zone for the day", () => {
    // 23:30 UTC on the 11th is already the 12th in Berlin
    expect(formatUpdated("2026-12-11T23:30:00Z", now, "Europe/Berlin")).toBe("Updated today at 00:30");
  });
});

// Run times and clocks are on the laptop's own clock, as the autopilot's 06:30 rule reads them.
const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m);
const iso = (day: number, h: number, m: number) => at(day, h, m).toISOString();

const run = (endedAt: string, r: Partial<RunRecord> = {}): RunRecord => ({
  startedAt: new Date(Date.parse(endedAt) - 60_000).toISOString(),
  endedAt,
  outcome: "ok",
  lines: [],
  waiting: 0,
  ...r,
});
const failed = (endedAt: string, reason = "check GEMINI_API_KEY in .env.local") => run(endedAt, { outcome: "failed", failed: { step: "judge", reason } });
const partial = (endedAt: string, waiting = 12) => run(endedAt, { outcome: "partial", waiting });
/** A run that started before 06:30 and ended after it. */
const straddling = run(iso(12, 6, 31), { startedAt: iso(12, 6, 29) });

// noon on the 12th: the latest 06:30 that has passed is today's
const noon = at(12, 12, 0);
// 05:00 on the 12th: the latest 06:30 that has passed is yesterday's
const early = at(12, 5, 0);
const judged = iso(10, 8, 15);

describe("formatStatus", () => {
  it.each([
    // state, when, runs (newest first), clock, line
    ["ok", "today", [run(iso(12, 6, 31))], noon, "ok", "Updated today at 06:31"],
    ["ok", "yesterday", [run(iso(11, 6, 31))], early, "ok", "Updated yesterday at 06:31"],
    ["ok", "older", [run(iso(10, 6, 31))], noon, "overdue", "Last updated 2 days ago"],
    ["partial", "today", [partial(iso(12, 6, 31))], noon, "partial", `Updated today at 06:31 · 12 papers still to judge, up to ${JUDGE_CONFIG.maxPapersPerRun} per update`],
    ["partial", "yesterday", [partial(iso(11, 6, 31), 1)], early, "partial", `Updated yesterday at 06:31 · 1 paper still to judge, up to ${JUDGE_CONFIG.maxPapersPerRun} per update`],
    ["partial", "older", [partial(iso(9, 6, 31))], noon, "overdue", "Last updated 3 days ago"],
    ["failed", "today", [failed(iso(12, 6, 31)), run(iso(11, 6, 31))], noon, "failed", "Today's update failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["failed", "yesterday", [failed(iso(11, 6, 31))], noon, "failed", "Yesterday's update failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["failed", "older", [failed(iso(9, 6, 31))], noon, "failed", "The update on 9 December failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["overdue", "today", [run(iso(12, 5, 10))], noon, "overdue", "Last updated today at 05:10"],
    ["overdue", "yesterday", [run(iso(11, 6, 31))], noon, "overdue", "Last updated yesterday at 06:31"],
    ["overdue", "older", [run(iso(5, 6, 31)), run(iso(4, 6, 31))], noon, "overdue", "Last updated 7 days ago"],
  ] as const)("%s, %s", (_state, _when, runs, clock, state, text) => {
    expect(formatStatus([...runs], judged, clock)).toEqual({ state, text });
  });

  it("falls back to the latest judged paper when no update has run, today, yesterday or older", () => {
    expect(formatStatus([], iso(12, 8, 15), noon)).toEqual({ state: "judged", text: "Updated today at 08:15" });
    expect(formatStatus([], iso(11, 8, 15), noon)).toEqual({ state: "judged", text: "Updated yesterday at 08:15" });
    expect(formatStatus([], judged, noon)).toEqual({ state: "judged", text: "Updated 10 December at 08:15" });
    expect(formatStatus([], undefined, noon)).toBeUndefined();
  });

  it("judges overdue by when a run started, as the autopilot does, and shows when it ended", () => {
    // 06:29 to 06:31: the autopilot still runs today, so the line is overdue
    expect(formatStatus([straddling], judged, at(12, 7, 0))).toEqual({ state: "overdue", text: "Last updated today at 06:31" });
    expect(formatStatus([run(iso(12, 6, 31), { startedAt: iso(12, 6, 30) })], judged, at(12, 7, 0))?.state).toBe("ok");
    // at 06:29 yesterday's 06:31 run is still the latest that was due
    expect(formatStatus([run(iso(11, 6, 31))], judged, at(12, 6, 29))?.text).toBe("Updated yesterday at 06:31");
  });

  it("is overdue exactly when the autopilot would run, unless the newest run failed", () => {
    const sets: RunRecord[][] = [
      [run(iso(12, 6, 31))],
      [straddling],
      [partial(iso(12, 6, 31))],
      [run(iso(12, 5, 10))],
      [run(iso(11, 6, 31))],
      [run(iso(10, 6, 31))],
      [run(iso(12, 9, 0)), failed(iso(12, 6, 31))],
      [run(iso(12, 6, 31), { failed: { step: "enrich", reason: "x" } })],
      [failed(iso(12, 9, 0)), run(iso(12, 6, 31))],
      [failed(iso(12, 6, 31)), run(iso(11, 6, 31))],
    ];
    const clocks = [at(12, 5, 0), at(12, 6, 29), at(12, 6, 30), at(12, 7, 0), noon, at(13, 6, 0), at(13, 7, 0), at(15, 12, 0)];
    for (const runs of sets)
      for (const now of clocks) {
        const state = formatStatus(runs, judged, now)?.state;
        if (succeeded(runs[0]!)) expect({ runs, now, overdue: state === "overdue" }).toEqual({ runs, now, overdue: isDue(now, runs) });
        else expect(state).toBe("failed");
      }
  });

  it("puts a failure before overdue, and an ok run after a failure clears it", () => {
    // failed today, last success three days ago: the failure says why
    expect(formatStatus([failed(iso(12, 6, 31)), run(iso(9, 6, 31))], judged, noon)?.state).toBe("failed");
    // a manual run that worked after this morning's failure
    expect(formatStatus([run(iso(12, 9, 0)), failed(iso(12, 6, 31))], judged, noon)?.text).toBe("Updated today at 09:00");
  });

  it("counts a run with a failed step as failed, as the autopilot does", () => {
    expect(formatStatus([run(iso(12, 6, 31), { failed: { step: "enrich", reason: "OpenAlex timed out" } })], judged, noon)?.text).toBe(
      "Today's update failed at 06:31: OpenAlex timed out",
    );
  });

  it("leaves out the reason when a failed run has none, and the wait when a partial run has none", () => {
    expect(formatStatus([run(iso(12, 6, 31), { outcome: "failed" })], judged, noon)?.text).toBe("Today's update failed at 06:31");
    expect(formatStatus([partial(iso(12, 6, 31), 0)], judged, noon)).toEqual({ state: "partial", text: "Updated today at 06:31" });
  });
});
