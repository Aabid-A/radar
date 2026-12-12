import type { Store } from "@/store/types";

export const FEEDBACK_KINDS = ["thumbs_up", "thumbs_down", "save"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

type Owner = { anonId: string } | { readerId: string };
type FeedbackStore = Pick<Store, "saveFeedback" | "removeFeedback" | "hideItem" | "unhideItem">;

/** Save: keep the paper (status exploring) and count a thumbs-up. Repeating it changes nothing. A hidden paper shows again. */
export async function saveItem(store: FeedbackStore, owner: Owner, paperId: string): Promise<void> {
  await store.saveFeedback(owner, paperId, "save");
  await store.saveFeedback(owner, paperId, "thumbs_up");
  await store.unhideItem(owner, paperId);
}

/** Not for me: a thumbs-down, and the paper is hidden from the reader's lists (search still finds it). */
export async function notForMe(store: FeedbackStore, owner: Owner, paperId: string): Promise<void> {
  await store.saveFeedback(owner, paperId, "thumbs_down");
  await store.hideItem(owner, paperId);
}

/** Undo for Not for me: drop the thumbs-down and show the paper again. */
export async function undoNotForMe(store: FeedbackStore, owner: Owner, paperId: string): Promise<void> {
  await store.removeFeedback(owner, paperId, "thumbs_down");
  await store.unhideItem(owner, paperId);
}
