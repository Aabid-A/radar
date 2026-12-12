import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, type Stats } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./update-runs";

/** A lock older than this is taken over even if its process seems alive (its pid may have been reused). */
export const STALE_LOCK_MS = 12 * 60 * 60 * 1000;
/** An unreadable (damaged) lock is taken over once it is this old. */
export const UNREADABLE_GRACE_MS = 5_000;
/** A takeover lock older than this was left by a run that crashed mid-takeover. */
export const STALE_TAKEOVER_MS = 30_000;

/** Who holds the lock. `pid` is missing when the lock file is damaged. */
export type LockHolder = { pid?: number; startedAt: string };
export type UpdateLock = { taken: true; release: () => void } | { taken: false; holder: LockHolder };

type Options = {
  now?: () => Date;
  isAlive?: (pid: number) => boolean;
  pid?: number;
  /** Tests only: runs after a lock was judged stale, before the takeover starts. */
  beforeTakeover?: () => void;
};

/** Whether a process is running. */
export const pidAlive = (pid: number): boolean => {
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

const stat = (file: string): Stats | undefined => {
  try {
    return statSync(file);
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

/**
 * Create `file` holding `text`, or return false if it exists. The text is written to a temporary
 * file first and hard-linked into place, so a lock file is never seen empty or half written.
 */
function createComplete(file: string, text: string): boolean {
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmp, text, { flag: "wx" });
  try {
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Remove `file` only if it is still the very file we wrote (same inode and contents). */
function removeIfSame(file: string, seen: Stats, text: string): void {
  const now = stat(file);
  if (now && now.ino === seen.ino && now.dev === seen.dev && readText(file) === text) rmSync(file, { force: true });
}

/**
 * Take the update lock (data/update.lock), so only one update run happens at a time. A lock
 * whose process is gone, that is older than STALE_LOCK_MS, or that is damaged and older than
 * UNREADABLE_GRACE_MS was left by a crashed run and is taken over. Takeovers are serialised by a
 * second lock (update.lock.takeover), and remove the stale lock only if it is still the same file
 * with the same contents, so a fresh lock another run just took is never removed.
 */
export function takeUpdateLock(dir = DATA_DIR, { now = () => new Date(), isAlive = pidAlive, pid = process.pid, beforeTakeover }: Options = {}): UpdateLock {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "update.lock");
  const takeoverFile = `${file}.takeover`;
  const age = (since: Date | string) => now().getTime() - new Date(since).getTime();
  let holder: LockHolder = { startedAt: now().toISOString() };

  for (let attempt = 0; attempt < 5; attempt++) {
    const mine = JSON.stringify({ pid, startedAt: now().toISOString() });
    if (createComplete(file, mine)) {
      const written = stat(file);
      return {
        taken: true,
        release: () => {
          if (written) removeIfSame(file, written, mine);
        },
      };
    }

    const seen = stat(file);
    const text = readText(file);
    if (!seen || text === undefined) continue; // released meanwhile: try again
    const parsed = parseHolder(text);
    if (parsed) {
      holder = parsed;
      if (isAlive(parsed.pid) && age(parsed.startedAt) < STALE_LOCK_MS) return { taken: false, holder };
    } else {
      holder = { startedAt: seen.mtime.toISOString() };
      if (age(seen.mtime) < UNREADABLE_GRACE_MS) return { taken: false, holder };
    }

    // The lock is stale. Take it over, one run at a time.
    beforeTakeover?.();
    const takeover = JSON.stringify({ pid, startedAt: now().toISOString() });
    if (!createComplete(takeoverFile, takeover)) {
      const other = stat(takeoverFile);
      if (other && age(other.mtime) >= STALE_TAKEOVER_MS) {
        removeIfSame(takeoverFile, other, readText(takeoverFile) ?? "");
        continue;
      }
      if (!other) continue;
      // Another run is taking it over right now; it or a newer run will hold the lock.
      return { taken: false, holder };
    }
    const takeoverStat = stat(takeoverFile);
    try {
      removeIfSame(file, seen, text);
    } finally {
      if (takeoverStat) removeIfSame(takeoverFile, takeoverStat, takeover);
    }
  }
  return { taken: false, holder };
}
