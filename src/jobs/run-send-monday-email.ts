import { authSecret } from "@/auth/tokens";
import { appUrl, resendSender } from "@/email/send";
import { sendMondayEmails } from "@/email/monday";
import { isWeek, previousWeek } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";

// Usage: npm run send:monday [week]. Sends the briefings of the week that just ended (the Monday run publishes them first).
const arg = process.argv[2];
const week = arg ?? previousWeek(new Date());
if (!isWeek(week)) throw new Error(`week must be a Monday as YYYY-MM-DD, got ${week}`);

const store = openStoreFromEnv();
try {
  console.log(JSON.stringify(await sendMondayEmails({ store, send: resendSender(), baseUrl: appUrl(), secret: authSecret() }, week)));
} finally {
  await store.close();
}
