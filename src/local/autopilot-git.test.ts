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
  const works = async () => {};
  const fails = async () => {
    throw new Error("git failed");
  };
  const online = { fetch: works, merge: works };
  const offline = { fetch: fails, merge: works };
  it("fast-forwards when behind", async () => expect(await pullFastForward(fake({ "rev-list": "0\t2" }), online)).toEqual({ status: "pulled" }));
  it("is up to date", async () => expect(await pullFastForward(fake({ "rev-list": "0\t0" }), online)).toEqual({ status: "up-to-date" }));
  it("skips when diverged", async () => expect(await pullFastForward(fake({ "rev-list": "1\t2" }), online)).toEqual({ status: "skipped", reason: "diverged from origin/main" }));
  it("skips when the merge fails", async () => expect(await pullFastForward(fake({ "rev-list": "0\t2" }), { fetch: works, merge: fails })).toEqual({ status: "skipped", reason: "diverged from origin/main" }));
  it("skips when fetch fails", async () => expect(await pullFastForward(fake({}), offline)).toEqual({ status: "skipped", reason: "no network" }));
});
