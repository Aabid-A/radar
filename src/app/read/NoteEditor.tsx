"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { MARK_LIMITS, type Note, type PageSize } from "@/pdf/marks";
import type { SaveState } from "./marks-saver";

type Props = {
  note: Note;
  /** True for a note just placed, not yet kept. */
  isNew: boolean;
  size: PageSize;
  saveState: SaveState;
  onType: (text: string) => void;
  /** `refocus`: closed with Escape or Done, so focus goes back to the note's marker. */
  onClose: (refocus: boolean) => void;
  onDelete: () => void;
};

/** The id of the open note's text box, so the reader can focus it inside the tap that opened it (the iPad keyboard opens only then). */
export const NOTE_TEXT_ID = "note-editor-text";

/** From how many characters the editor shows the count against the limit. */
const COUNT_FROM = MARK_LIMITS.noteText - 400;

const STATUS: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving",
  // short: the toolbar says the rest
  retrying: "Not saved yet",
  refused: "Couldn't be saved",
};

/** The upper part of a page: a note there opens its editor below the marker, lower down above it. */
const OPENS_BELOW_UNTIL = 0.55;

/**
 * The open note: its text, Delete and Done. It sits on the page next to the note's marker and scrolls with it, so the
 * iPad scrolls it clear of the on-screen keyboard as the text box takes focus. Saves as the reader types; Escape,
 * Done or a tap anywhere else closes it.
 */
export function NoteEditor({ note, isNew, size, saveState, onType, onClose, onDelete }: Props) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // A tap or click anywhere but the editor or a note's marker closes it. Taken at the end of the tap, so a finger
  // that scrolls or pinches the page (which cancels the pointer) leaves the note open.
  useEffect(() => {
    let down: number | undefined;
    const outside = (e: Event) => {
      const t = e.target as Element | null;
      return !t?.closest?.(".note-editor, .note-marker");
    };
    const onDown = (e: PointerEvent) => void (down = outside(e) ? e.pointerId : undefined);
    const onUp = (e: PointerEvent) => {
      if (down === e.pointerId && outside(e)) close.current(false);
      down = undefined;
    };
    const onCancel = () => void (down = undefined);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onCancel, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onCancel, true);
    };
  }, []);

  const blank = note.text.trim() === "";
  const status = blank ? (isNew ? "Type to keep this note" : "Left empty, this note is deleted") : STATUS[saveState];
  const below = note.y / size.height < OPENS_BELOW_UNTIL;
  const place = { "--note-x": `${(note.x / size.width) * 100}%`, "--note-y": `${(note.y / size.height) * 100}%` } as CSSProperties;

  return (
    <div
      className="note-editor"
      data-side={below ? "below" : "above"}
      style={place}
      role="dialog"
      aria-label={`Note on page ${note.page}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          onClose(true);
        }
      }}
    >
      <label className="note-editor-label" htmlFor={NOTE_TEXT_ID}>
        Note · page {note.page}
      </label>
      <textarea
        id={NOTE_TEXT_ID}
        className="note-editor-text"
        value={note.text}
        maxLength={MARK_LIMITS.noteText}
        rows={4}
        placeholder="Type a note"
        onChange={(e) => onType(e.target.value)}
      />
      <div className="note-editor-foot">
        <p className="note-editor-status" role="status" data-state={blank ? "blank" : saveState}>
          {status}
          {note.text.length >= COUNT_FROM && (
            <span className="note-editor-count">
              {" "}
              · {note.text.length.toLocaleString("en")} / {MARK_LIMITS.noteText.toLocaleString("en")}
            </span>
          )}
        </p>
        <div className="note-editor-actions">
          <button type="button" className="note-editor-button" onClick={onDelete}>
            {isNew ? "Discard" : "Delete"}
          </button>
          <button type="button" className="note-editor-button note-editor-done" onClick={() => onClose(true)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
