import { authSecret } from "@/auth/tokens";
import { appUrl, resendSender } from "@/email/send";
import { sendMissedMondayEmails } from "@/email/monday";
import { isWeek, previousWeek, weekOf } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";

// Usage: npm run send:monday [week]. Sends the briefings of the week that just ended (the Monday run publishes them first),
// and catches up the week before it for readers who missed it. With an explicit week, sends only that week.
const arg = process.argv[2];
if (arg !== undefined && !isWeek(arg)) throw new Error(`week must be a Monday as YYYY-MM-DD, got ${arg}`);
const last = previousWeek(new Date());
const weeks = arg ? [arg] : [weekOf(new Date(Date.parse(last) - 7 * 86_400_000)), last];

const store = openStoreFromEnv();
try {
  console.log(JSON.stringify(await sendMissedMondayEmails({ store, send: resendSender(), baseUrl: appUrl(), secret: authSecret() }, weeks)));
} finally {
  await store.close();
}
