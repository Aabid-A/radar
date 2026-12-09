import { normalizeEmail } from "@/auth/email-address";
import { underCap } from "@/store/rate-cap";
import { WAITLIST_CONFIG } from "@/config/industries";
import type { Store } from "@/store/types";

export type WaitlistResult = "joined" | "already" | "busy";

/**
 * Put an address on the waitlist. Throws InvalidEmailError if it is not an email.
 * Returns "busy" after `maxJoinsPerWindow` join attempts in the current window: a cap
 * on bot floods, since the form has no other friction.
 */
export async function joinWaitlist(store: Store, raw: string, now: Date = new Date()): Promise<WaitlistResult> {
  const email = normalizeEmail(raw);
  if (!(await underCap(store, "waitlist", WAITLIST_CONFIG.maxJoinsPerWindow, WAITLIST_CONFIG.windowMs, now))) return "busy";
  return (await store.addToWaitlist(email)) ? "joined" : "already";
}
