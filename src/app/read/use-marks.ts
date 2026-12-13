"use client";

import { useCallback, useEffect, useState } from "react";
import type { Mark } from "@/pdf/marks";
import { trackUnsaved } from "../components/refresh-on-focus";
import { applyStep, groupByPage, reverse, storableStep, storedWithUnsaved, type MarksByPage, type Step } from "./marks-by-page";
import { MarksSaver, type SaveState } from "./marks-saver";
import { UndoHistory } from "./undo-history";

/**
 * The reader's marks on one paper: what each page shows, undo, and saving on their own (MarksSaver). Marks saved on
 * another device arrive with the page's refresh when this tab comes back (RefreshOnFocus), with this device's unsaved
 * changes kept on top.
 */
export function useMarks(saveUrl: string, stored: readonly Mark[]) {
  const [pages, setPages] = useState<MarksByPage>(() => groupByPage(stored));
  const [state, setState] = useState<SaveState>("saved");
  const [canUndo, setCanUndo] = useState(false);
  const [history] = useState(() => new UndoHistory());
  const [saver] = useState(
    () =>
      new MarksSaver({
        send: (change, keepalive) => fetch(saveUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change), keepalive }),
        onState: setState,
      }),
  );

  const apply = useCallback(
    (step: Step) => {
      saver.record(step);
      setPages((p) => applyStep(p, step));
    },
    [saver],
  );

  /**
   * Does a step (a stroke drawn, marks erased) and keeps it for undo. Steps in one `run` (UndoHistory) undo as one.
   */
  const commit = useCallback(
    (drawn: Step, run?: string) => {
      if (drawn.added.length === 0 && drawn.removed.length === 0) return;
      const step = storableStep(drawn);
      history.push(step, run);
      setCanUndo(true);
      apply(step);
    },
    [apply, history],
  );

  /** Shows and saves a step with no undo of its own: a note's text as it is typed (see note-session.ts). */
  const save = useCallback((step: Step) => apply(storableStep(step)), [apply]);

  /** Undoes the last step: false when there was none. */
  const undoLast = useCallback((): boolean => {
    const step = history.pop();
    setCanUndo(history.size > 0);
    if (step) apply(reverse(step));
    return !!step;
  }, [apply, history]);

  // marks from another device, brought by a refresh of the page, even one that lands while a save is on its way
  const [seen, setSeen] = useState(stored);
  if (stored !== seen) {
    setSeen(stored);
    setPages(storedWithUnsaved(stored, saver.unsaved()));
  }

  // no refresh while changes are on their way, and a last save as the page goes away
  useEffect(() => {
    const untrack = trackUnsaved(() => saver.busy);
    const onHide = () => saver.leave();
    const onVisibility = () => (document.visibilityState === "hidden" ? saver.leave() : void saver.flush());
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      untrack();
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      saver.dispose();
    };
  }, [saver]);

  /** Sends every change now and waits for the laptop to have them: true when nothing is left unsaved. */
  const settle = useCallback(() => saver.settle(), [saver]);

  return { pages, commit, save, undo: undoLast, canUndo, state, settle };
}
