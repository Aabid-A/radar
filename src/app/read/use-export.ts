"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * "unsaved": some marks hadn't reached the laptop, so the export would have missed them. "failed": the laptop couldn't
 * be reached or couldn't make the file.
 */
export type ExportState = "idle" | "exporting" | "unsaved" | "failed";

/** How long a failed export is said in the toolbar before the save status comes back. */
const SHOW_FAILURE_MS = 12_000;

/** How long the browser keeps the file's address after the download starts: Safari reads it after the click. */
const KEEP_URL_MS = 60_000;

/**
 * Exports the paper with its marks: waits for every mark to reach the laptop (`settle`), asks the laptop for the
 * marked-up PDF, and downloads it under `fileName`. Fetched rather than linked, so the toolbar can show progress and
 * say when it failed. On the iPad, Safari offers the download and keeps it in Files (Downloads), from where it can be
 * shared.
 */
export function useExport(exportUrl: string, fileName: string, settle: () => Promise<boolean>) {
  const [state, setState] = useState<ExportState>("idle");
  const busy = useRef(false);
  const clear = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(clear.current), []);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    clearTimeout(clear.current);
    setState("exporting");
    const fail = (why: "unsaved" | "failed") => {
      setState(why);
      clear.current = setTimeout(() => setState("idle"), SHOW_FAILURE_MS);
    };
    try {
      if (!(await settle())) return fail("unsaved");
      const res = await fetch(exportUrl).catch(() => undefined);
      if (!res?.ok) return fail("failed");
      download(await res.blob(), fileName);
      setState("idle");
    } catch {
      fail("failed");
    } finally {
      busy.current = false;
    }
  }, [exportUrl, fileName, settle]);

  return { state, start };
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_URL_MS);
}
