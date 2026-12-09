import { isWeek, previousWeek } from "@/rank/rank";
import { publishBriefings } from "@/rank/publish";
import { openStoreFromEnv } from "@/store";

// Usage: npm run publish:briefings [week]. The week is a Monday (YYYY-MM-DD); default is the week that just ended.
const arg = process.argv[2];
const week = arg ?? previousWeek(new Date());
if (!isWeek(week)) throw new Error(`week must be a Monday as YYYY-MM-DD, got ${week}`);

const store = openStoreFromEnv();
try {
  console.log(JSON.stringify(await publishBriefings(store, week)));
} finally {
  await store.close();
}
