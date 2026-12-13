import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openStoreFromEnv } from "@/store";
import { BREAKDOWN, fixturePaper, JUDGED } from "@/learn/fixture";
import { PERSONAL_OWNER } from "../feedback/owner";
import { review } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const broken = vi.hoisted(() => ({ store: false }));
vi.mock("@/learn/review", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/learn/review")>();
  return {
    ...real,
    answerReview: (...args: Parameters<typeof real.answerReview>) => (broken.store ? Promise.reject(new Error("database is locked")) : real.answerReview(...args)),
  };
});

const paper = fixturePaper("2612.00001");
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};
const answer = (question: string, result: string, paperId = paper.id) => review(null, form({ paper: paperId, question, result }));
const cards = async () => {
  const store = openStoreFromEnv();
  try {
    return await store.listReviewCards(PERSONAL_OWNER);
  } finally {
    await store.close();
  }
};

let dir: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T09:00:00"));
  dir = await mkdtemp(join(tmpdir(), "radar-review-"));
  vi.stubEnv("DATABASE_URL", `sqlite:${join(dir, "radar.db")}`);
  vi.stubEnv("RADAR_MODE", "personal");
  const store = openStoreFromEnv();
  await store.migrate();
  await store.savePapers([paper]);
  await store.saveScores(paper.id, JUDGED);
  await store.saveBreakdown(paper.id, BREAKDOWN, 10);
  await store.recordOpening(PERSONAL_OWNER, paper.id);
  await store.close();
  vi.setSystemTime(new Date("2026-12-14T09:00:00"));
});
afterEach(async () => {
  broken.store = false;
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("review action", () => {
  it("keeps Got it and says when the question comes back", async () => {
    expect(await answer("0", "got")).toEqual({ kind: "got", days: 3 });
    expect(await cards()).toMatchObject([{ paperId: paper.id, question: 0, step: 1, due: "2026-12-17" }]);
  });

  it("keeps Missed it and says it comes back tomorrow", async () => {
    expect(await answer("1", "missed")).toEqual({ kind: "missed" });
    expect(await cards()).toMatchObject([{ question: 1, step: 0, due: "2026-12-15" }]);
  });

  it("refuses a second answer to the same question, and keeps nothing more", async () => {
    await answer("0", "got");
    expect(await answer("0", "missed")).toEqual({ kind: "not-due" });
    expect(await cards()).toMatchObject([{ question: 0, step: 1 }]);
  });

  it("refuses a bad form and keeps nothing", async () => {
    expect(await answer("0", "maybe")).toEqual({ kind: "failed" });
    expect(await answer("-1", "got")).toEqual({ kind: "failed" });
    expect(await answer("0", "got", "")).toEqual({ kind: "failed" });
    expect(await cards()).toEqual([]);
  });

  it("does nothing on the hosted site", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    expect(await answer("0", "got")).toEqual({ kind: "failed" });
    vi.stubEnv("RADAR_MODE", "personal");
    expect(await cards()).toEqual([]);
  });

  it("logs why an answer couldn't be kept, without the question or answer, and says it failed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    broken.store = true;
    expect(await answer("0", "got")).toEqual({ kind: "failed" });
    expect(log).toHaveBeenCalledWith("Couldn't keep a review answer: database is locked");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/picks the plan|learned verifier/);
  });
});
