/** What the notes box tells the reader about its note. */
export type NoteStatus = "idle" | "saving" | "saved" | "error";

/** How long typing must pause before the note is stored. */
export const PAUSE_MS = 800;

export type NoteAutosave = {
  /** The reader typed: store `text` once typing pauses. */
  change(text: string): void;
  /** Store the newest text now, if it isn't stored yet (focus left the box, the page was hidden or closed in-app). */
  flush(): Promise<void>;
  /** The page is being unloaded: hand the newest unstored text to `send`, which outlives the page. */
  leave(): void;
};

/**
 * The notes box's saving, without React. One save at a time, always of the newest text, so an older save
 * never lands after a newer one. A failed save is retried by the next change, flush or leave.
 * `save` resolves true when the note is stored; `send` is a fire-and-forget save for a page being unloaded.
 */
export function createNoteAutosave(deps: {
  initial: string;
  save: (text: string) => Promise<boolean>;
  send: (text: string) => void;
  onStatus: (status: NoteStatus) => void;
  pauseMs?: number;
}): NoteAutosave {
  const { save, send, onStatus, pauseMs = PAUSE_MS } = deps;
  let stored = deps.initial;
  let latest = deps.initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();

  const run = async () => {
    const text = latest;
    if (text === stored) return;
    onStatus("saving");
    try {
      const ok = await save(text);
      if (ok) stored = text;
      // A blank note on a paper that isn't saved is simply not kept: nothing to report.
      onStatus(ok ? "saved" : text.trim() === "" ? "idle" : "error");
    } catch {
      onStatus("error");
    }
  };

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    queue = queue.then(run);
    return queue;
  };

  return {
    change(text) {
      latest = text;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), pauseMs);
    },
    flush,
    leave() {
      clearTimeout(timer);
      timer = undefined;
      if (latest === stored) return;
      send(latest);
      // Counted as stored, so a page restored from the back/forward cache doesn't send it twice.
      stored = latest;
    },
  };
}
