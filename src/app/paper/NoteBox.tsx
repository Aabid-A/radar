"use client";

import { useEffect, useRef, useState } from "react";
import { saveNote } from "@/app/feedback/actions";
import { trackUnsaved } from "@/app/components/refresh-on-focus";
import { createNoteAutosave, type NoteAutosave, type NoteStatus } from "./note-autosave";

const STATUS_TEXT: Record<NoteStatus, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save the note. Check the connection; it tries again when you next type.",
};

/**
 * The reader's note on a paper. It stores itself after a pause in typing, when the box loses focus and
 * when the reader leaves the page, so there is no Save button. A note on a paper that isn't saved saves it
 * (see `saveNote`).
 */
export function NoteBox({ paperId, initial, maxLength, isSaved }: { paperId: string; initial: string; maxLength: number; isSaved: boolean }) {
  const [note, setNote] = useState(initial);
  const [status, setStatus] = useState<NoteStatus>("idle");
  const autosave = useRef<NoteAutosave | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const saver = createNoteAutosave({
      initial,
      save: async (text) => (await saveNote(paperId, text)).stored,
      // a page being unloaded can't wait for a server action; a beacon outlives it
      send: (text) => {
        const form = new FormData();
        form.set("paper", paperId);
        form.set("note", text);
        navigator.sendBeacon("/paper/note", form);
      },
      onStatus: setStatus,
    });
    autosave.current = saver;
    // the page waits to refresh while the note isn't stored (see RefreshOnFocus)
    const untrack = trackUnsaved(saver.pending);
    const onHidden = () => {
      if (document.visibilityState === "hidden") void saver.flush();
    };
    const onPageHide = () => saver.leave();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      untrack();
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      // leaving within the app: the server action call carries on after this component is gone
      void saver.flush();
    };
    // `initial` only seeds the saver; a refresh of the page must not reset what the reader typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId]);

  // A refresh brought a note written on another device (#94): show it, unless the reader is in the box or
  // has text here that isn't stored yet.
  useEffect(() => {
    if (document.activeElement === box.current || !autosave.current?.adopt(initial)) return;
    setNote(initial);
  }, [initial]);

  const id = `note-${paperId}`;
  return (
    <div className="note-box">
      <label htmlFor={id} className="label">
        Your note
      </label>
      <textarea
        id={id}
        ref={box}
        value={note}
        maxLength={maxLength}
        rows={4}
        placeholder="What would you build with this?"
        aria-describedby={`${id}-hint ${id}-status`}
        onChange={(e) => {
          setNote(e.target.value);
          autosave.current?.change(e.target.value);
        }}
        onBlur={() => void autosave.current?.flush()}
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
