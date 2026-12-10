import { normalizeEmail } from "@/auth/email-address";
import { underCap } from "@/store/rate-cap";
import { WAITLIST_CONFIG } from "@/config/industries";
import type { Store } from "@/store/types";

export type WaitlistResult = "joined" | "already" | "busy";

/**
 * Put an address on the waitlist. Throws InvalidEmailError if it is not an email.
 * Returns "busy" after a client's own limit, or after `maxJoinsPerWindow` join attempts in the current window: a cap
 * on bot floods, since the form has no other friction.
 */
export async function joinWaitlist(store: Store, raw: string, now: Date = new Date(), client?: string): Promise<WaitlistResult> {
  const email = normalizeEmail(raw);
  // A client past its own limit is turned away before it can use up the site-wide cap.
  if (client && !(await underCap(store, `waitlist-client:${client}`, WAITLIST_CONFIG.maxAttemptsPerClient, WAITLIST_CONFIG.windowMs, now))) return "busy";
  if (!(await underCap(store, "waitlist", WAITLIST_CONFIG.maxJoinsPerWindow, WAITLIST_CONFIG.windowMs, now))) return "busy";
  return (await store.addToWaitlist(email)) ? "joined" : "already";
}
