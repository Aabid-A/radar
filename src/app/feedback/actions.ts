"use server";

import { revalidatePath } from "next/cache";
import { isPersonal } from "@/config/mode";
import * as ranking from "@/rank/feedback";
import { formatMix, parseMix } from "@/rank/mix";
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

async function act(formData: FormData, run: typeof ranking.saveItem): Promise<void> {
  const paperId = String(formData.get("paper") ?? "");
  if (!paperId) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    if (!(await store.hasPaper(paperId))) return;
    await run(store, (await feedbackOwner(store, true))!, paperId);
  } finally {
    await store.close();
  }
  revalidatePath("/", "layout");
}

/** Save: kept as saved (exploring) plus a thumbs-up. Pressing it again changes nothing. */
export async function save(formData: FormData): Promise<void> {
  await act(formData, ranking.saveItem);
}
/** Not for me: a thumbs-down, and the paper is hidden from the reader's lists. */
export async function notForMe(formData: FormData): Promise<void> {
  await act(formData, ranking.notForMe);
}
/** Undo Not for me: drops the thumbs-down and shows the paper again. */
export async function undoNotForMe(formData: FormData): Promise<void> {
  await act(formData, ranking.undoNotForMe);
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

/**
 * Keep the reader's note on a paper; the notes box calls it as the reader types. A note on a paper that
 * isn't saved yet saves it (exploring). Returns whether the note is stored.
 */
export async function saveNote(paperId: string, note: string): Promise<{ stored: boolean }> {
  if (typeof paperId !== "string" || !paperId || typeof note !== "string") return { stored: false };
  const store = openStoreFromEnv();
  let kept = { stored: false, newlySaved: false };
  try {
    await store.migrate();
    if (!(await store.hasPaper(paperId))) return { stored: false };
    kept = await ranking.keepNote(store, (await feedbackOwner(store, true))!, paperId, note.slice(0, MAX_NOTE_LENGTH));
  } finally {
    await store.close();
  }
  // Only a newly saved paper changes the rest of the page (Save becomes Saved) and the Saved page.
  if (kept.newlySaved) revalidatePath("/", "layout");
  return { stored: kept.stored };
}

/**
 * Keep the reader's mix on the server, so every device ranks the same; null goes back to the official
 * ranking. Personal mode only (#94): a hosted Radar keeps the mix in the link and the browser.
 */
export async function saveMix(raw: string | null): Promise<void> {
  // a server action takes anything a client sends
  if (raw !== null && typeof raw !== "string") return;
  const mix = raw === null ? undefined : parseMix(raw);
  if (!isPersonal() || (raw !== null && !mix)) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    await store.saveMix((await feedbackOwner(store, true))!, mix && formatMix(mix));
  } finally {
    await store.close();
  }
  revalidatePath("/", "layout");
}
