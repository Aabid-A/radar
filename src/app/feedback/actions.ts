"use server";

import { revalidatePath } from "next/cache";
import { FEEDBACK_KINDS, type FeedbackKind } from "@/rank/feedback";
import { openStoreFromEnv } from "@/store";
import { MAX_NOTE_LENGTH, SAVED_STATUSES, type SavedStatus } from "@/store/types";
import { feedbackOwner } from "./owner";

/** Toggle one reaction: pressing the active button takes it back. */
export async function react(formData: FormData): Promise<void> {
  const paperId = String(formData.get("paper") ?? "");
  const kind = String(formData.get("kind") ?? "") as FeedbackKind;
  if (!paperId || !FEEDBACK_KINDS.includes(kind)) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    if (!(await store.hasPaper(paperId))) return;
    const owner = (await feedbackOwner(store, true))!;
    const has = (await store.listFeedback(owner)).some((f) => f.paperId === paperId && f.kind === kind);
    if (has) await store.removeFeedback(owner, paperId, kind);
    else await store.saveFeedback(owner, paperId, kind);
  } finally {
    await store.close();
  }
  revalidatePath("/", "layout");
}

/** Keep a note and a status on a saved paper. Does nothing for a paper that isn't saved. */
export async function updateSaved(formData: FormData): Promise<void> {
  const paperId = String(formData.get("paper") ?? "");
  const status = String(formData.get("status") ?? "") as SavedStatus;
  const note = String(formData.get("note") ?? "").trim().slice(0, MAX_NOTE_LENGTH);
  if (!paperId || !SAVED_STATUSES.includes(status)) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    if (owner) await store.updateSaved(owner, paperId, { note, status });
  } finally {
    await store.close();
  }
  revalidatePath("/", "layout");
}
