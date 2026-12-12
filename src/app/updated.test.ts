import { describe, expect, it } from "vitest";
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

// noon on the 12th: the latest 06:30 that has passed is today's
const noon = new Date("2026-12-12T12:00:00Z");
// 05:00 on the 12th: the latest 06:30 that has passed is yesterday's
const early = new Date("2026-12-12T05:00:00Z");
const judged = "2026-12-10T08:15:00Z";

describe("formatStatus", () => {
  it.each([
    // state, when, runs (newest first), clock, line
    ["ok", "today", [run("2026-12-12T06:31:00Z")], noon, "ok", "Updated today at 06:31"],
    ["ok", "yesterday", [run("2026-12-11T06:31:00Z")], early, "ok", "Updated yesterday at 06:31"],
    ["ok", "older", [run("2026-12-10T06:31:00Z")], noon, "overdue", "Last updated 2 days ago"],
    ["partial", "today", [partial("2026-12-12T06:31:00Z")], noon, "partial", "Updated today at 06:31 · 12 papers wait for the next update"],
    ["partial", "yesterday", [partial("2026-12-11T06:31:00Z", 1)], early, "partial", "Updated yesterday at 06:31 · 1 paper waits for the next update"],
    ["partial", "older", [partial("2026-12-09T06:31:00Z")], noon, "overdue", "Last updated 3 days ago"],
    ["failed", "today", [failed("2026-12-12T06:31:00Z"), run("2026-12-11T06:31:00Z")], noon, "failed", "Today's update failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["failed", "yesterday", [failed("2026-12-11T06:31:00Z")], noon, "failed", "Yesterday's update failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["failed", "older", [failed("2026-12-09T06:31:00Z")], noon, "failed", "The update on 9 December failed at 06:31: check GEMINI_API_KEY in .env.local"],
    ["overdue", "today", [run("2026-12-12T05:10:00Z")], noon, "overdue", "Last updated today at 05:10"],
    ["overdue", "yesterday", [run("2026-12-11T06:31:00Z")], noon, "overdue", "Last updated yesterday at 06:31"],
    ["overdue", "older", [run("2026-12-05T06:31:00Z"), run("2026-12-04T06:31:00Z")], noon, "overdue", "Last updated 7 days ago"],
  ] as const)("%s, %s", (_state, _when, runs, clock, state, text) => {
    expect(formatStatus([...runs], judged, clock, "UTC")).toEqual({ state, text });
  });

  it("falls back to the latest judged paper when no update has run, today, yesterday or older", () => {
    expect(formatStatus([], "2026-12-12T08:15:00Z", noon, "UTC")).toEqual({ state: "judged", text: "Updated today at 08:15" });
    expect(formatStatus([], "2026-12-11T08:15:00Z", noon, "UTC")).toEqual({ state: "judged", text: "Updated yesterday at 08:15" });
    expect(formatStatus([], judged, noon, "UTC")).toEqual({ state: "judged", text: "Updated 10 December at 08:15" });
    expect(formatStatus([], undefined, noon, "UTC")).toBeUndefined();
  });

  it("counts a run as due at 06:30 exactly", () => {
    expect(formatStatus([run("2026-12-12T06:30:00Z")], judged, noon, "UTC")?.state).toBe("ok");
    expect(formatStatus([run("2026-12-12T06:29:00Z")], judged, noon, "UTC")?.state).toBe("overdue");
    // at 06:29 yesterday's 06:31 run is still the latest that was due
    expect(formatStatus([run("2026-12-11T06:31:00Z")], judged, new Date("2026-12-12T06:29:00Z"), "UTC")?.text).toBe("Updated yesterday at 06:31");
  });

  it("puts a failure before overdue, and an ok run after a failure clears it", () => {
    // failed today, last success three days ago: the failure says why
    expect(formatStatus([failed("2026-12-12T06:31:00Z"), run("2026-12-09T06:31:00Z")], judged, noon, "UTC")?.state).toBe("failed");
    // a manual run that worked after this morning's failure
    expect(formatStatus([run("2026-12-12T09:00:00Z"), failed("2026-12-12T06:31:00Z")], judged, noon, "UTC")?.text).toBe("Updated today at 09:00");
  });

  it("leaves out the reason when a failed run has none, and the wait when a partial run has none", () => {
    expect(formatStatus([run("2026-12-12T06:31:00Z", { outcome: "failed" })], judged, noon, "UTC")?.text).toBe("Today's update failed at 06:31");
    expect(formatStatus([partial("2026-12-12T06:31:00Z", 0)], judged, noon, "UTC")).toEqual({ state: "partial", text: "Updated today at 06:31" });
  });

  it("uses the reader's time zone for the day and for 06:30", () => {
    // 05:45 UTC is 06:45 in Berlin: today's run in Berlin, before 06:30 in UTC
    const r = [run("2026-12-12T05:45:00Z")];
    expect(formatStatus(r, judged, noon, "Europe/Berlin")?.text).toBe("Updated today at 06:45");
    expect(formatStatus(r, judged, noon, "UTC")?.text).toBe("Last updated today at 05:45");
  });
});
