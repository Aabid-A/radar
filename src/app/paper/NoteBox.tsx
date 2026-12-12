"use client";

import { useEffect, useRef, useState } from "react";
import { saveNote } from "@/app/feedback/actions";

/** How long typing must pause before the note is stored. */
const PAUSE_MS = 800;

type Status = "idle" | "saving" | "saved" | "error";

const STATUS_TEXT: Record<Status, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save the note. Check the connection; it tries again when you next type.",
};

/**
 * The reader's note on a paper. It stores itself after a pause in typing and when the box loses focus,
 * so there is no Save button. A note on a paper that isn't saved saves it (see `saveNote`).
 */
export function NoteBox({ paperId, initial, maxLength, isSaved }: { paperId: string; initial: string; maxLength: number; isSaved: boolean }) {
  const [note, setNote] = useState(initial);
  const [status, setStatus] = useState<Status>("idle");
  const stored = useRef(initial);
  const latest = useRef(initial);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // One save at a time, always of the newest text, so an older save never lands after a newer one.
  const flush = () => {
    clearTimeout(timer.current);
    queue.current = queue.current.then(async () => {
      const text = latest.current;
      if (text === stored.current) return;
      setStatus("saving");
      try {
        const { stored: ok } = await saveNote(paperId, text);
        if (ok) stored.current = text;
        // A blank note on a paper that isn't saved is simply not kept: nothing to report.
        setStatus(ok ? "saved" : text.trim() === "" ? "idle" : "error");
      } catch {
        setStatus("error");
      }
    });
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  const id = `note-${paperId}`;
  return (
    <div className="note-box">
      <label htmlFor={id} className="label">
        Your note
      </label>
      <textarea
        id={id}
        value={note}
        maxLength={maxLength}
        rows={4}
        placeholder="What would you build with this?"
        aria-describedby={`${id}-hint ${id}-status`}
        onChange={(e) => {
          setNote(e.target.value);
          latest.current = e.target.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, PAUSE_MS);
        }}
        onBlur={flush}
      />
      <p className="note-foot">
        <span id={`${id}-hint`} className="meta">
          {isSaved ? "Saves as you type." : "Saves as you type, and adds the paper to Saved as Exploring."}
        </span>
        <span id={`${id}-status`} className="note-status" role="status" data-status={status}>
          {STATUS_TEXT[status]}
        </span>
      </p>
    </div>
  );
}
