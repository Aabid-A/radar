import type { Store } from "@/store/types";

export const FEEDBACK_KINDS = ["thumbs_up", "thumbs_down", "save"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

type Owner = { anonId: string } | { readerId: string };
type FeedbackStore = Pick<Store, "saveFeedback" | "removeFeedback" | "hideItem" | "unhideItem">;
type NoteStore = FeedbackStore & Pick<Store, "updateSaved">;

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

/**
 * Keep the reader's note on a paper. Notes live with saved papers, so a note on a paper that isn't saved
 * saves it first (as Save does: exploring plus a thumbs-up). A blank note never saves a paper.
 * `stored`: the note is kept; `newlySaved`: the paper was saved because of it.
 */
export async function keepNote(store: NoteStore, owner: Owner, paperId: string, note: string): Promise<{ stored: boolean; newlySaved: boolean }> {
  if (await store.updateSaved(owner, paperId, { note })) return { stored: true, newlySaved: false };
  if (note.trim() === "") return { stored: false, newlySaved: false };
  await saveItem(store, owner, paperId);
  return { stored: await store.updateSaved(owner, paperId, { note }), newlySaved: true };
}
