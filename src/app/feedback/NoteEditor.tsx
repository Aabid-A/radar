"use client";

import { useState, type ReactNode } from "react";
import { MAX_NOTE_LENGTH, type SavedStatus } from "@/store/types";
import { updateSaved } from "./actions";

type Props = {
  paperId: string;
  title: string;
  note: string;
  status: SavedStatus;
  statuses: { value: SavedStatus; label: string }[];
  /** The row's other actions (move, remove), shown after the toggle. */
  children: ReactNode;
};

/** A saved paper's action row: the note toggle first, then the other actions; the open form takes its own row below. */
export function NoteEditor({ paperId, title, note, status, statuses, children }: Props) {
  const [open, setOpen] = useState(false);
  const formId = `edit-${paperId}`;
  const label = note ? "Edit note" : "Add a note";
  async function keep(formData: FormData) {
    await updateSaved(formData);
    setOpen(false);
  }
  return (
    <>
      <div className="saved-actions">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={formId}
          aria-label={open ? `Close the note for ${title}` : `${label} for ${title}`}
          onClick={() => setOpen(!open)}
        >
          {open ? "Close" : label}
        </button>
        {children}
      </div>
      {open && (
        <form id={formId} action={keep} className="stack saved-edit">
          <input type="hidden" name="paper" value={paperId} />
          <label htmlFor={`note-${paperId}`}>Note</label>
          <textarea id={`note-${paperId}`} name="note" defaultValue={note} maxLength={MAX_NOTE_LENGTH} rows={4} />
          <label htmlFor={`status-${paperId}`}>Status</label>
          <select id={`status-${paperId}`} name="status" defaultValue={status}>
            {statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="submit" className="button-primary">
            Save changes
          </button>
        </form>
      )}
    </>
  );
}
