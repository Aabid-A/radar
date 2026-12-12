import { cache } from "react";
import { connection } from "next/server";
import { isDue, succeeded } from "@/local/autopilot-plan";
import { latestRuns, RECORDS_KEPT, type RunRecord } from "@/local/update-runs";
import { openStoreFromEnv } from "@/store";

/** When the latest item was judged (ISO), read once per request however many places show it. */
export const latestUpdate = cache(async (): Promise<string | undefined> => {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    return await store.latestJudgedAt();
  } finally {
    await store.close();
  }
});

/** The status line's state: failed and overdue are drawn a little brighter than ok and partial. */
export type StatusState = "ok" | "partial" | "failed" | "overdue" | "judged";
export type StatusLine = { state: StatusState; text: string };

/** The status line, read once per request however many places show it, on every request (never frozen at build time). */
export const statusLine = cache(async (): Promise<StatusLine | undefined> => {
  await connection();
  const runs = latestRuns(RECORDS_KEPT);
  return formatStatus(runs, runs.length > 0 ? undefined : await latestUpdate(), new Date());
});

const dayKey = (d: Date, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(d);
const clock = (d: Date, timeZone?: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(d);
/** Whole calendar days from one "YYYY-MM-DD" to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "today", "yesterday" or "9 December", for when `at` falls on the reader's clock. */
function dayWord(at: Date, now: Date, timeZone?: string): string {
  const gap = daysBetween(dayKey(at, timeZone), dayKey(now, timeZone));
  if (gap === 0) return "today";
  if (gap === 1) return "yesterday";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone }).format(at);
}

/** When the data last changed, from the latest judged item: "Updated today at 06:31", "Updated yesterday at 06:31", "Updated 9 December at 06:31". */
export function formatUpdated(judgedAt: string, now: Date, timeZone?: string): string {
  const at = new Date(judgedAt);
  return `Updated ${dayWord(at, now, timeZone)} at ${clock(at, timeZone)}`;
}

/**
 * The status line (ADR 0008) from the run records (newest first), the latest judged paper's time and the clock
 * (the reader's, which is the laptop's, as the autopilot uses):
 * - the newest run failed: "Today's update failed at 06:31: <reason>" (a failure beats overdue: it says why);
 * - otherwise overdue exactly when the autopilot's `isDue` says a run is due: "Last updated 2 days ago"
 *   (or "today/yesterday at 06:31");
 * - ok: "Updated today at 06:31"; partial adds " · 12 papers wait for the next update";
 * - no run yet: "Updated … at …" from the latest judged paper, or nothing when nothing is judged.
 * The times shown are when a run ended. The list is kept whole because `isDue` reads it.
 */
export function formatStatus(runs: RunRecord[], judgedAt: string | undefined, now: Date): StatusLine | undefined {
  const newest = runs[0];
  if (!newest) return judgedAt ? { state: "judged", text: formatUpdated(judgedAt, now) } : undefined;
  const at = new Date(newest.endedAt);

  if (!succeeded(newest)) {
    const day = dayWord(at, now);
    const which = day === "today" ? "Today's update" : day === "yesterday" ? "Yesterday's update" : `The update on ${day}`;
    const reason = newest.failed?.reason ? `: ${newest.failed.reason}` : "";
    return { state: "failed", text: `${which} failed at ${clock(at)}${reason}` };
  }

  if (isDue(now, runs)) {
    const gap = daysBetween(dayKey(at), dayKey(now));
    const when = gap <= 1 ? `${dayWord(at, now)} at ${clock(at)}` : `${gap} days ago`;
    return { state: "overdue", text: `Last updated ${when}` };
  }

  const updated = `Updated ${dayWord(at, now)} at ${clock(at)}`;
  if (newest.outcome === "partial" && newest.waiting > 0) {
    const waiting = newest.waiting === 1 ? "1 paper waits" : `${newest.waiting} papers wait`;
    return { state: "partial", text: `${updated} · ${waiting} for the next update` };
  }
  return { state: newest.outcome, text: updated };
}
