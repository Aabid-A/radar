import { describe, expect, it } from "vitest";
import { pullFastForward, readGitState } from "./autopilot-git";

const fake = (answers: Record<string, string | Error>) => (...args: string[]) => {
  const a = answers[args[0] === "rev-list" ? "rev-list" : args.join(" ")] ?? "";
  if (a instanceof Error) throw a;
  return a;
};

describe("readGitState", () => {
  it("reads the branch and cleanliness", () => {
    expect(readGitState(fake({ "rev-parse --abbrev-ref HEAD": "main", "status --porcelain": "" }))).toEqual({ branch: "main", clean: true });
    expect(readGitState(fake({ "rev-parse --abbrev-ref HEAD": "x", "status --porcelain": " M a.ts" }))).toEqual({ branch: "x", clean: false });
  });
});

describe("pullFastForward", () => {
  it("fast-forwards when behind", () => expect(pullFastForward(fake({ "rev-list": "0\t2" }))).toEqual({ status: "pulled" }));
  it("is up to date", () => expect(pullFastForward(fake({ "rev-list": "0\t0" }))).toEqual({ status: "up-to-date" }));
  it("skips when diverged", () => expect(pullFastForward(fake({ "rev-list": "1\t2" }))).toEqual({ status: "skipped", reason: "diverged from origin/main" }));
  it("skips when fetch fails", () => expect(pullFastForward(fake({ "fetch origin main": new Error("offline") }))).toEqual({ status: "skipped", reason: "no network" }));
});
