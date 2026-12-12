import { describe, expect, it } from "vitest";
import { isDue, lastDueTime, planAutopilot, planPull, planSite } from "./autopilot-plan";
import type { RunRecord } from "./update-runs";

const at = (s: string) => new Date(s); // no zone: local time
const run = (startedAt: string, extra: Partial<RunRecord> = {}): RunRecord => ({ startedAt: at(startedAt).toISOString(), endedAt: at(startedAt).toISOString(), outcome: "ok", lines: [], waiting: 0, ...extra });
const main = { branch: "main", clean: true };

describe("lastDueTime", () => {
  it("is today's 06:30 once it has passed and yesterday's before it", () => {
    expect(lastDueTime(at("2026-12-12T09:00:00"))).toEqual(at("2026-12-12T06:30:00"));
    expect(lastDueTime(at("2026-12-12T06:30:00"))).toEqual(at("2026-12-12T06:30:00"));
    expect(lastDueTime(at("2026-12-12T06:29:00"))).toEqual(at("2026-12-11T06:30:00"));
  });
});

describe("isDue", () => {
  it("is due when nothing has ever run", () => expect(isDue(at("2026-12-12T06:30:00"), [])).toBe(true));
  it("is not due after a successful run this morning", () => expect(isDue(at("2026-12-12T09:00:00"), [run("2026-12-12T06:31:00")])).toBe(false));
  it("runs once after sleeping through 06:30", () => {
    const now = at("2026-12-12T09:00:00");
    expect(isDue(now, [run("2026-12-11T06:31:00")])).toBe(true);
    expect(isDue(now, [run("2026-12-12T09:00:00"), run("2026-12-11T06:31:00")])).toBe(false);
  });
  it("runs once after a week away", () => expect(isDue(at("2026-12-12T08:00:00"), [run("2026-12-05T06:31:00")])).toBe(true));
  it("is not due before 06:30 when yesterday's run happened", () => expect(isDue(at("2026-12-12T05:00:00"), [run("2026-12-11T06:40:00")])).toBe(false));
  it("is still due after a failed run", () => {
    expect(isDue(at("2026-12-12T09:00:00"), [run("2026-12-12T06:31:00", { outcome: "failed", failed: { step: "Import", reason: "x" } })])).toBe(true);
    expect(isDue(at("2026-12-12T09:00:00"), [run("2026-12-12T06:31:00", { outcome: "partial", failed: { step: "Enrich", reason: "x" } })])).toBe(true);
  });
  it("counts a partial run with papers waiting as done", () => expect(isDue(at("2026-12-12T09:00:00"), [run("2026-12-12T06:31:00", { outcome: "partial", waiting: 5 })])).toBe(false));
});

describe("planAutopilot", () => {
  const now = at("2026-12-12T09:00:00");
  it("does nothing when not due", () => expect(planAutopilot({ now, runs: [run("2026-12-12T07:00:00")], git: main })).toEqual({ run: false, reason: "already updated since 06:30" }));
  it("pulls then updates on a clean main", () => expect(planAutopilot({ now, runs: [], git: main })).toEqual({ run: true, steps: [{ step: "pull" }, { step: "update" }] }));
  it("skips the pull on another branch", () => expect(planAutopilot({ now, runs: [], git: { branch: "agent/1-x", clean: true } })).toEqual({ run: true, steps: [{ step: "skip-pull", reason: "not on main" }, { step: "update" }] }));
  it("skips the pull with local changes", () => expect(planAutopilot({ now, runs: [], git: { branch: "main", clean: false } })).toEqual({ run: true, steps: [{ step: "skip-pull", reason: "local changes" }, { step: "update" }] }));
});

describe("planPull", () => {
  it("skips without network", () => expect(planPull({ fetched: false, ahead: 0, behind: 0 })).toEqual({ status: "skipped", reason: "no network" }));
  it("is up to date", () => expect(planPull({ fetched: true, ahead: 0, behind: 0 })).toEqual({ status: "up-to-date" }));
  it("leaves local commits alone", () => expect(planPull({ fetched: true, ahead: 2, behind: 0 })).toEqual({ status: "up-to-date" }));
  it("fast-forwards when only behind", () => expect(planPull({ fetched: true, ahead: 0, behind: 3 })).toEqual({ status: "pulled" }));
  it("skips when diverged", () => expect(planPull({ fetched: true, ahead: 1, behind: 3 })).toEqual({ status: "skipped", reason: "diverged from origin/main" }));
});

describe("planSite", () => {
  it.each([
    ["the pull brought new code", { status: "pulled" }, "old", "new", true, "build"],
    ["an earlier run pulled but didn't get to build", { status: "up-to-date" }, "old", "new", true, "build"],
    ["there is no build yet", { status: "up-to-date" }, undefined, "new", false, "build"],
    ["the code did not change", { status: "up-to-date" }, "same", "same", true, "none"],
    ["the pull brought only what is already built", { status: "pulled" }, "same", "same", true, "none"],
    ["built by hand, while the site serves an older build", { status: "up-to-date" }, "same", "same", false, "restart"],
    ["work in progress", { status: "skipped", reason: "local changes" }, "old", "new", false, "none"],
    ["another branch", { status: "skipped", reason: "not on main" }, "old", "new", true, "none"],
  ] as const)("%s", (_, pull, built, code, servesLive, action) => {
    expect(planSite({ pull, built, code, servesLive }).action).toBe(action);
  });

  it("says why it doesn't build", () => {
    expect(planSite({ pull: { status: "skipped", reason: "not on main" }, built: "a", code: "b", servesLive: true })).toEqual({ action: "none", reason: "the pull was skipped (not on main)" });
    expect(planSite({ pull: { status: "up-to-date" }, built: "a", code: "a", servesLive: true })).toEqual({ action: "none", reason: "the code did not change" });
  });
});
