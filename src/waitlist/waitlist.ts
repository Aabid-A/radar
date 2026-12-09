import { isEmail } from "@/auth/auth";
import type { Store } from "@/store/types";

export type WaitlistResult = "joined" | "already";

/** Put an address on the waitlist. Throws a message the visitor can act on if it is not an email. */
export async function joinWaitlist(store: Store, email: string): Promise<WaitlistResult> {
  const clean = email.trim().toLowerCase();
  if (!isEmail(clean)) throw new Error("Enter a valid email address");
  return (await store.addToWaitlist(clean)) ? "joined" : "already";
}
