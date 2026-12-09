import { normalizeEmail } from "@/auth/email-address";
import { WAITLIST_CONFIG } from "@/config/industries";
import type { Store } from "@/store/types";

export type WaitlistResult = "joined" | "already" | "busy";

/**
 * Put an address on the waitlist. Throws InvalidEmailError if it is not an email.
 * Returns "busy" when the list grew by more than `maxJoinsPerWindow` recently: a cap
 * on bot floods, since the form has no other friction.
 */
export async function joinWaitlist(store: Store, raw: string, now: Date = new Date()): Promise<WaitlistResult> {
  const email = normalizeEmail(raw);
  const since = new Date(now.getTime() - WAITLIST_CONFIG.windowMs);
  if ((await store.countWaitlistSince(since)) >= WAITLIST_CONFIG.maxJoinsPerWindow) return "busy";
  return (await store.addToWaitlist(email)) ? "joined" : "already";
}
