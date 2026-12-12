import { cache } from "react";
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

const dayKey = (d: Date, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(d);

/** When the data last changed, from the latest judged item: "Updated today at 06:31", "Updated yesterday at 06:31", "Updated 9 December at 06:31". */
export function formatUpdated(judgedAt: string, now: Date, timeZone?: string): string {
  const at = new Date(judgedAt);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);
  const day = dayKey(at, timeZone);
  const when =
    day === dayKey(now, timeZone)
      ? "today"
      : day === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000), timeZone)
        ? "yesterday"
        : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone }).format(at);
  return `Updated ${when} at ${time}`;
}
