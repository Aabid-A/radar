"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * "unsaved": some marks hadn't reached the laptop, so the export would have missed them. "locked": the PDF is
 * encrypted, so no marks can be written into it. "unreadable": the laptop couldn't read the PDF to write them in.
 * "no-copy": the laptop had no copy of the PDF and couldn't fetch one from arXiv. "failed": the laptop couldn't be
 * reached or couldn't make the file.
 */
export type ExportState = "idle" | "exporting" | "unsaved" | "locked" | "unreadable" | "no-copy" | "failed";

/** What a refused export (src/app/export) says is wrong: 502 is arXiv out of reach, 422 the PDF itself. */
export async function refusal(res: Response): Promise<"locked" | "unreadable" | "no-copy" | "failed"> {
  if (res.status === 502) return "no-copy";
  if (res.status !== 422) return "failed";
  const body = (await res.json().catch(() => undefined)) as { reason?: unknown } | undefined;
  return body?.reason === "locked" || body?.reason === "unreadable" ? body.reason : "failed";
}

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
    const fail = (why: Exclude<ExportState, "idle" | "exporting">) => {
      setState(why);
      clear.current = setTimeout(() => setState("idle"), SHOW_FAILURE_MS);
    };
    try {
      if (!(await settle())) return fail("unsaved");
      const res = await fetch(exportUrl).catch(() => undefined);
      if (!res) return fail("failed");
      if (!res.ok) return fail(await refusal(res));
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
