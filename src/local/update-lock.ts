import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./update-runs";

/** A lock older than this is taken over even if its process seems alive (its pid may have been reused). */
export const STALE_LOCK_MS = 12 * 60 * 60 * 1000;
/** An unreadable lock younger than this may be one another run is still writing, so it counts as held. */
export const UNREADABLE_GRACE_MS = 5_000;

/** Who holds the lock. `pid` is missing while the lock file can't be read yet. */
export type LockHolder = { pid?: number; startedAt: string };
export type UpdateLock = { taken: true; release: () => void } | { taken: false; holder: LockHolder };

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

const readText = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

const parseHolder = (text: string | undefined): { pid: number; startedAt: string } | undefined => {
  try {
    const h = JSON.parse(text ?? "") as { pid: number; startedAt: string };
    return Number.isInteger(h.pid) && !Number.isNaN(Date.parse(h.startedAt)) ? h : undefined;
  } catch {
    return undefined;
  }
};

const mtime = (file: string): Date | undefined => {
  try {
    return statSync(file).mtime;
  } catch {
    return undefined;
  }
};

/**
 * Take the update lock (data/update.lock), so only one update run happens at a time. A lock
 * whose process is gone, that is older than STALE_LOCK_MS, or that has been unreadable for
 * UNREADABLE_GRACE_MS was left by a crashed run and is taken over. A takeover renames the stale
 * lock aside first, so when two runs race for it only the one whose rename succeeds goes on.
 */
export function takeUpdateLock(
  dir = DATA_DIR,
  { now = () => new Date(), isAlive = pidAlive, pid = process.pid }: { now?: () => Date; isAlive?: (pid: number) => boolean; pid?: number } = {},
): UpdateLock {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "update.lock");
  let holder: LockHolder = { startedAt: now().toISOString() };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      writeFileSync(file, JSON.stringify({ pid, startedAt: now().toISOString() }), { flag: "wx" });
      return {
        taken: true,
        release: () => {
          if (parseHolder(readText(file))?.pid === pid) rmSync(file, { force: true });
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    const text = readText(file);
    if (text === undefined) continue; // removed meanwhile: try again
    const parsed = parseHolder(text);
    const age = (since: Date | string | undefined) => now().getTime() - (since === undefined ? 0 : new Date(since).getTime());
    if (parsed) {
      holder = parsed;
      if (isAlive(parsed.pid) && age(parsed.startedAt) < STALE_LOCK_MS) return { taken: false, holder };
    } else {
      const written = mtime(file);
      if (!written) continue;
      holder = { startedAt: written.toISOString() };
      if (age(written) < UNREADABLE_GRACE_MS) return { taken: false, holder };
    }
    // Take over: move the stale lock aside. Only one racing run's rename can find it.
    const aside = `${file}.stale.${pid}`;
    try {
      renameSync(file, aside);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw e;
    }
    if (readText(aside) === text) {
      rmSync(aside, { force: true });
      continue;
    }
    // We moved a newer lock another run had just taken: put it back and leave it to that run.
    try {
      linkSync(aside, file);
    } catch {
      // A third run already holds data/update.lock; it stays the holder.
    }
    rmSync(aside, { force: true });
    return { taken: false, holder: parseHolder(readText(file)) ?? holder };
  }
  return { taken: false, holder };
}
