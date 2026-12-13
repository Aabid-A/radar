"use client";

import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Mark, PageSize } from "@/pdf/marks";
import { PdfPage, type Tool } from "./PdfPage";
import { nextZoom, stepDensity } from "./render-scale";
import { ReaderToolbar } from "./ReaderToolbar";
import { useMarks } from "./use-marks";

type Props = {
  pdfUrl: string;
  marksUrl: string;
  marks: readonly Mark[];
  /** The original on arXiv, always one tap away. */
  arxivUrl: string;
  paperUrl: string;
};

/** `known`: pages 1 to `known` have their real size; the rest are sized like page 1 until theirs arrives. */
type Loaded = { doc: PDFDocumentProxy; sizes: PageSize[]; known: number };
type Failure = "unreachable" | "not-at-source" | "unreadable";

/** The widest a page is drawn at zoom 1, in CSS pixels: a comfortable reading width on a laptop. */
const PAGE_MAX_WIDTH = 900;

/** How many pages' sizes are read before the page list is updated with them. */
const SIZE_BATCH = 25;

/** PDF.js, loaded in the browser only, with its worker; once per page load. */
let pdfjs: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | undefined;
function loadPdfJs() {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    return lib;
  });
  return pdfjs;
}

/** Screen pixels per CSS pixel, pinch zoom included, in quarter steps; follows the screen as it changes. */
function useDensity(): number {
  const [density, setDensity] = useState(1);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => setDensity(stepDensity(window.devicePixelRatio * (window.visualViewport?.scale ?? 1)));
    // redrawn once a pinch settles, not on every step of it
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 250);
    };
    read();
    window.addEventListener("resize", later);
    window.visualViewport?.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", later);
      window.visualViewport?.removeEventListener("resize", later);
    };
  }, []);
  return density;
}

/**
 * Radar's PDF reader: the paper's pages, the reader's marks on them, and the toolbar. On the iPad the Pencil draws
 * and a finger scrolls and zooms; on a laptop the mouse or trackpad draws and the wheel scrolls.
 */
export function PdfReader({ pdfUrl, marksUrl, marks: stored, arxivUrl, paperUrl }: Props) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failure, setFailure] = useState<Failure>();
  const [attempt, setAttempt] = useState(0);
  const [tool, setTool] = useState<Tool>({ kind: "pen", colour: "ink" });
  const [zoom, setZoom] = useState(1);
  const [columnWidth, setColumnWidth] = useState(0);
  const column = useRef<HTMLDivElement>(null);
  const density = useDensity();
  const { pages, commit, undo, canUndo, state } = useMarks(marksUrl, stored);

  useEffect(() => {
    let task: PDFDocumentLoadingTask | undefined;
    let gone = false;
    const abort = new AbortController();
    (async () => {
      const res = await fetch(pdfUrl, { signal: abort.signal }).catch(() => undefined);
      if (gone) return;
      // 403: Radar refused the request (another site's, or a proxy in the way); arXiv wasn't the problem
      if (!res?.ok) return setFailure(res?.status === 404 ? "not-at-source" : res?.status === 403 ? "unreadable" : "unreachable");
      const data = new Uint8Array(await res.arrayBuffer());
      const lib = await loadPdfJs();
      if (gone) return;
      task = lib.getDocument({ data });
      const doc = await task.promise;
      // The pages show as soon as the first is ready, every page sized like it; the others' real sizes follow in
      // batches, so a 300-page PDF doesn't keep the reader waiting. A page whose size matches keeps its object. A page
      // takes no marks until its real size is known (PdfPage), so a mark is never stored against a guessed size.
      const sizeOf = async (n: number): Promise<PageSize> => {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
        return { width, height };
      };
      const first = await sizeOf(1);
      let sizes: PageSize[] = Array.from({ length: doc.numPages }, () => first);
      if (gone) return;
      setLoaded({ doc, sizes, known: 1 });
      for (let n = 2; n <= doc.numPages && !gone; n++) {
        const size = await sizeOf(n);
        if (size.width !== first.width || size.height !== first.height) {
          sizes = sizes.slice();
          sizes[n - 1] = size;
        }
        if ((n % SIZE_BATCH === 0 || n === doc.numPages) && !gone) setLoaded({ doc, sizes, known: n });
      }
    })().catch(() => !gone && setFailure("unreadable"));
    return () => {
      gone = true;
      abort.abort();
      void task?.destroy();
    };
  }, [pdfUrl, attempt]);

  // the reading column's width, which zoom 1 fits the pages to
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setColumnWidth(e?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A Pencil on iPad Safari would also scroll the page. Its touches say "stylus": stopping them keeps the page still
  // while the pointer events still draw. A finger's touches are left alone, so it scrolls and pinches as usual.
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const stopStylus = (e: TouchEvent) => {
      if ([...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === "stylus")) e.preventDefault();
    };
    el.addEventListener("touchstart", stopStylus, { passive: false });
    el.addEventListener("touchmove", stopStylus, { passive: false });
    return () => {
      el.removeEventListener("touchstart", stopStylus);
      el.removeEventListener("touchmove", stopStylus);
    };
  }, []);

  // Cmd-Z or Ctrl-Z undoes the last mark
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  const onZoom = useCallback((direction: 1 | -1) => setZoom((z) => nextZoom(z, direction)), []);
  const pageWidth = Math.round(Math.min(columnWidth, PAGE_MAX_WIDTH) * zoom);

  return (
    <div className="reader-body">
      <ReaderToolbar
        tool={tool}
        onTool={setTool}
        onUndo={undo}
        canUndo={canUndo}
        zoom={zoom}
        onZoom={onZoom}
        saveState={state}
        arxivUrl={arxivUrl}
        paperUrl={paperUrl}
        disabled={!loaded}
        showTools={!failure}
      />
      {failure && (
        <ReaderProblem
          failure={failure}
          onRetry={() => {
            setFailure(undefined);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {/* kept while a problem shows, so its width is still measured for a retry */}
      <div ref={column} className="reader-column" hidden={!!failure}>
        {failure ? null : !loaded || pageWidth === 0 ? (
          <div className="reader-loading" aria-busy="true">
            <p>Getting the PDF. The first time, Radar fetches it from arXiv and keeps a copy, which takes a few seconds.</p>
            <div className="reader-page-skeleton" />
          </div>
        ) : (
          <div className="reader-pages">
            {loaded.sizes.map((size, i) => (
              <PdfPage
                key={i}
                doc={loaded.doc}
                number={i + 1}
                size={size}
                cssWidth={pageWidth}
                density={density}
                sizeKnown={i < loaded.known}
                marks={pages.get(i + 1) ?? NO_MARKS}
                tool={tool}
                onCommit={commit}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const NO_MARKS: readonly Mark[] = [];

/** Why the PDF isn't here, and what to do. The toolbar's "arXiv PDF" stays as the way to the original. */
function ReaderProblem({ failure, onRetry }: { failure: Failure; onRetry: () => void }) {
  const message = {
    unreachable: "arXiv couldn't be reached, so Radar has no copy of this PDF yet. Try again in a moment, or open the arXiv PDF above.",
    "not-at-source": "arXiv has no PDF for this paper. Its page on arXiv may link another version.",
    unreadable: "This PDF couldn't be shown here. The arXiv PDF above opens the original.",
  }[failure];
  return (
    <div className="reader-problem" role="alert">
      <p>{message}</p>
      {failure === "unreachable" && (
        <div className="reader-problem-actions">
          <button type="button" className="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
