import { MARK_LIMITS, type Note } from "@/pdf/marks";
import { fitText } from "./cut-text";
import type { Step } from "./marks-by-page";

/**
 * A note open in the editor. `original` is the note as it was when opened (null for a new one); `note` is what the
 * editor shows; `sent` is the last version saved while typing, so a closed tab keeps what was typed.
 */
export type NoteSession = { original: Note | null; note: Note; sent: Note | null };

/**
 * What the reader does when a session moves on: `undoable` goes on the undo history as one step (placing, editing or
 * deleting a note), `quiet` is saved without one (text typed so far, or taking back a new note's draft).
 */
export type NoteOutcome = { undoable?: Step; quiet?: Step };

const blank = (text: string) => text.trim() === "";

export const openNote = (note: Note): NoteSession => ({ original: note, note, sent: null });
export const newNote = (note: Note): NoteSession => ({ original: null, note, sent: null });

/**
 * The reader typed: the note shows the new text, and saves it without an undo step, so typing undoes as one step
 * when the note closes. Blank text isn't saved (the server keeps no empty notes); the last text that was stays.
 * Text past the server's limit is cut here: iPad Safari's maxLength counts an emoji as one character where the
 * server counts two units, so a paste could otherwise make a note that never saves.
 */
export function typed(session: NoteSession, typedText: string): { session: NoteSession; outcome: NoteOutcome } {
  const text = fitText(typedText, MARK_LIMITS.noteText);
  const note = { ...session.note, text };
  if (blank(text)) return { session: { ...session, note }, outcome: {} };
  return { session: { ...session, note, sent: note }, outcome: { quiet: { added: [note], removed: [] } } };
}

/**
 * The note closes. A new note with text is placed; a new one left empty is discarded. An existing note emptied is
 * deleted; one whose text changed is edited. Each is one undo step from how the note was when it opened.
 */
export function closed(session: NoteSession): NoteOutcome {
  const { original, note, sent } = session;
  if (!original) {
    if (blank(note.text)) return sent ? { quiet: { added: [], removed: [sent] } } : {};
    return { undoable: { added: [note], removed: [] } };
  }
  if (blank(note.text)) return { undoable: { added: [], removed: [original] } };
  if (note.text === original.text) return {};
  return { undoable: { added: [note], removed: [original] } };
}

/** The reader deletes the note: one undo step brings back the note as it was when it opened. */
export function deleted(session: NoteSession): NoteOutcome {
  const { original, sent } = session;
  if (!original) return sent ? { quiet: { added: [], removed: [sent] } } : {};
  return { undoable: { added: [], removed: [original] } };
}
