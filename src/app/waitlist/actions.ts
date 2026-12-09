"use server";

import { redirect } from "next/navigation";
import { openStoreFromEnv } from "@/store";
import { joinWaitlist } from "@/waitlist/waitlist";

export async function joinWaitlistAction(formData: FormData): Promise<void> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    await joinWaitlist(store, String(formData.get("email") ?? ""));
  } catch (e) {
    const message = e instanceof Error && e.message.startsWith("Enter") ? e.message : "Could not save your email. Try again later.";
    redirect(`/waitlist?error=${encodeURIComponent(message)}`);
  } finally {
    await store.close();
  }
  // Same page whether the address was new or already there, so the form never reveals who has signed up.
  redirect("/waitlist?joined=1");
}
