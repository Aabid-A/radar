"use server";

import { redirect } from "next/navigation";
import { InvalidEmailError } from "@/auth/email-address";
import { clientId } from "../client-id";
import { openStoreFromEnv } from "@/store";
import { joinWaitlist, type WaitlistResult } from "@/waitlist/waitlist";

export async function joinWaitlistAction(formData: FormData): Promise<void> {
  const store = openStoreFromEnv();
  let result: WaitlistResult;
  try {
    await store.migrate();
    result = await joinWaitlist(store, String(formData.get("email") ?? ""), new Date(), await clientId());
  } catch (e) {
    redirect(`/waitlist?error=${e instanceof InvalidEmailError ? "invalid_email" : "save_failed"}`);
  } finally {
    await store.close();
  }
  if (result === "busy") redirect("/waitlist?error=busy");
  // Same page whether the address was new or already there, so the form never reveals who has signed up.
  redirect("/waitlist?joined=1");
}
