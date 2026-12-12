import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./update-runs";

/** A lock older than this is taken over even if its process seems alive (its pid may have been reused). */
export const STALE_LOCK_MS = 12 * 60 * 60 * 1000;

export type LockHolder = { pid: number; startedAt: string };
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

const readHolder = (file: string): LockHolder | undefined => {
  try {
    const h = JSON.parse(readFileSync(file, "utf8")) as LockHolder;
    return Number.isInteger(h.pid) && !Number.isNaN(Date.parse(h.startedAt)) ? h : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Take the update lock (data/update.lock), so only one update run happens at a time. A lock
 * whose process is gone, that is unreadable, or that is older than STALE_LOCK_MS was left by a
 * crashed run and is taken over.
 */
export function takeUpdateLock(
  dir = DATA_DIR,
  { now = () => new Date(), isAlive = pidAlive, pid = process.pid }: { now?: () => Date; isAlive?: (pid: number) => boolean; pid?: number } = {},
): UpdateLock {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "update.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, JSON.stringify({ pid, startedAt: now().toISOString() } satisfies LockHolder), { flag: "wx" });
      return {
        taken: true,
        release: () => {
          if (readHolder(file)?.pid === pid) rmSync(file, { force: true });
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    const holder = readHolder(file);
    if (holder && isAlive(holder.pid) && now().getTime() - Date.parse(holder.startedAt) < STALE_LOCK_MS) return { taken: false, holder };
    rmSync(file, { force: true });
  }
  const holder = readHolder(file);
  if (holder) return { taken: false, holder };
  throw new Error("Could not take the update lock in data/update.lock.");
}
