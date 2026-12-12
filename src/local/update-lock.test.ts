import { fork } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { STALE_LOCK_MS, STALE_TAKEOVER_MS, takeUpdateLock, UNREADABLE_GRACE_MS, type UpdateLock } from "./update-lock";

const dirs: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "radar-lock-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const aged = (file: string, ms: number) => {
  const t = new Date(Date.now() - ms);
  utimesSync(file, t, t);
};
const staleLock = (dir: string, text = JSON.stringify({ pid: 1, startedAt: new Date().toISOString() })) => writeFileSync(join(dir, "update.lock"), text);
const deadOne = (q: number) => q !== 1;
const at = (iso: string) => () => new Date(iso);

describe("takeUpdateLock", () => {
  it("blocks a second update run while the first holds the lock", () => {
    const dir = tmp();
    const first = takeUpdateLock(dir, { pid: 100, now: at("2026-12-12T06:30:00Z"), isAlive: () => true });
    expect(first.taken).toBe(true);
    const second = takeUpdateLock(dir, { pid: 200, now: at("2026-12-12T06:35:00Z"), isAlive: () => true });
    expect(second).toEqual({ taken: false, holder: { pid: 100, startedAt: "2026-12-12T06:30:00.000Z" } });
  });

  it("frees the lock on release, for the next update run", () => {
    const dir = tmp();
    const first = takeUpdateLock(dir, { pid: 100, isAlive: () => true });
    if (!first.taken) throw new Error("expected the lock");
    first.release();
    expect(existsSync(join(dir, "update.lock"))).toBe(false);
    expect(takeUpdateLock(dir, { pid: 200, isAlive: () => true }).taken).toBe(true);
  });

  it("takes over a lock whose process is gone (a crashed run)", () => {
    const dir = tmp();
    takeUpdateLock(dir, { pid: 100, now: at("2026-12-12T06:30:00Z") });
    const next = takeUpdateLock(dir, { pid: 200, now: at("2026-12-12T06:35:00Z"), isAlive: (pid) => pid !== 100 });
    expect(next.taken).toBe(true);
  });

  it("takes over a lock older than the limit even if its pid looks alive", () => {
    const dir = tmp();
    takeUpdateLock(dir, { pid: 100, now: () => new Date(0) });
    expect(takeUpdateLock(dir, { pid: 200, now: () => new Date(STALE_LOCK_MS + 1), isAlive: () => true }).taken).toBe(true);
  });

  it("treats a fresh unreadable lock as held: another run may still be writing it", () => {
    const dir = tmp();
    writeFileSync(join(dir, "update.lock"), "");
    expect(takeUpdateLock(dir, { pid: 200 }).taken).toBe(false);
  });

  it("takes over an unreadable lock once it is older than the grace time", () => {
    const dir = tmp();
    const file = join(dir, "update.lock");
    writeFileSync(file, "");
    const old = new Date(Date.now() - UNREADABLE_GRACE_MS - 1000);
    utimesSync(file, old, old);
    expect(takeUpdateLock(dir, { pid: 200 }).taken).toBe(true);
  });

  it("lets only one of two runs take over the same stale lock", () => {
    const dir = tmp();
    writeFileSync(join(dir, "update.lock"), JSON.stringify({ pid: 1, startedAt: new Date().toISOString() }));
    let a: UpdateLock | undefined;
    // Run A does its whole takeover while run B sits between "the holder is dead" and taking the lock over.
    const b = takeUpdateLock(dir, {
      pid: 200,
      isAlive: (p) => {
        if (p === 1 && !a) a = takeUpdateLock(dir, { pid: 100, isAlive: (q) => q !== 1 });
        return p !== 1;
      },
    });
    expect(a?.taken).toBe(true);
    expect(b).toEqual({ taken: false, holder: expect.objectContaining({ pid: 100 }) });
    expect(readdirSync(dir)).toEqual(["update.lock"]);
  });

  it("keeps one holder when a third run arrives while a slow run is still taking over", () => {
    const dir = tmp();
    staleLock(dir);
    let b: UpdateLock | undefined;
    let c: UpdateLock | undefined;
    // A judged the lock stale; before A acts, B takes it over and C finds it held.
    const a = takeUpdateLock(dir, {
      pid: 100,
      isAlive: deadOne,
      beforeTakeover: () => {
        b ??= takeUpdateLock(dir, { pid: 200, isAlive: deadOne });
        c ??= takeUpdateLock(dir, { pid: 300, isAlive: deadOne });
      },
    });
    expect([a.taken, b?.taken, c?.taken]).toEqual([false, true, false]);
    expect(readdirSync(dir)).toEqual(["update.lock"]);
  });

  it("doesn't mistake another run's new lock for an empty stale one", () => {
    const dir = tmp();
    staleLock(dir, "");
    aged(join(dir, "update.lock"), UNREADABLE_GRACE_MS + 60_000);
    let b: UpdateLock | undefined;
    const a = takeUpdateLock(dir, { pid: 100, isAlive: (q) => q === 200, beforeTakeover: () => void (b ??= takeUpdateLock(dir, { pid: 200 })) });
    expect([a.taken, b?.taken]).toEqual([false, true]);
    expect(readdirSync(dir)).toEqual(["update.lock"]);
  });

  it("leaves the takeover to a run that is already taking over", () => {
    const dir = tmp();
    staleLock(dir);
    writeFileSync(join(dir, "update.lock.takeover"), JSON.stringify({ pid: 300, startedAt: new Date().toISOString() }));
    expect(takeUpdateLock(dir, { pid: 200, isAlive: deadOne }).taken).toBe(false);
  });

  it("clears a takeover lock left by a run that crashed mid-takeover", () => {
    const dir = tmp();
    staleLock(dir);
    writeFileSync(join(dir, "update.lock.takeover"), "{}");
    aged(join(dir, "update.lock.takeover"), STALE_TAKEOVER_MS + 1000);
    expect(takeUpdateLock(dir, { pid: 200, isAlive: deadOne }).taken).toBe(true);
    expect(readdirSync(dir)).toEqual(["update.lock"]);
  });

  it("gives exactly one holder when 8 processes race for a stale lock", async () => {
    const trials = Array.from({ length: 6 }, () => {
      const dir = tmp();
      writeFileSync(join(dir, "update.lock"), JSON.stringify({ pid: 999_999, startedAt: new Date().toISOString() }));
      return dir;
    });
    const start = Date.now() + 3000;
    const kids = Array.from({ length: 8 }, () =>
      fork(join(import.meta.dirname, "update-lock.race-child.ts"), [String(start), ...trials], { execArgv: ["--import", "tsx"] }),
    );
    const results = await Promise.all(kids.map((k) => new Promise<boolean[]>((done) => k.once("message", (m) => done(m as boolean[])))));
    kids.forEach((k) => k.send("exit"));
    await Promise.all(kids.map((k) => new Promise((done) => k.once("exit", done))));
    const holders = trials.map((_, i) => results.filter((r) => r[i]).length);
    expect(holders).toEqual(trials.map(() => 1));
    for (const dir of trials) expect(readdirSync(dir)).toEqual(["update.lock"]);
  }, 30_000);

  it("doesn't remove a lock another run took over", () => {
    const dir = tmp();
    const old = takeUpdateLock(dir, { pid: 100, now: () => new Date(0) });
    takeUpdateLock(dir, { pid: 200, now: () => new Date(STALE_LOCK_MS + 1), isAlive: () => true });
    if (old.taken) old.release();
    expect(takeUpdateLock(dir, { pid: 300, now: () => new Date(STALE_LOCK_MS + 2), isAlive: () => true }).taken).toBe(false);
  });

  it("detects a real dead process", () => {
    const dir = tmp();
    writeFileSync(join(dir, "update.lock"), JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: new Date().toISOString() }));
    expect(takeUpdateLock(dir).taken).toBe(true);
  });
});
