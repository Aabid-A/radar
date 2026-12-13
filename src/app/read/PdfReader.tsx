"use client";

import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { isTextHighlight, newMarkId, type HighlightColour, type Mark, type Note, type PageSize, type TextHighlight } from "@/pdf/marks";
import { HighlightMenu } from "./HighlightMenu";
import { NOTE_TEXT_ID, NoteEditor } from "./NoteEditor";
import { closed, deleted, newNote, openNote, typed, type NoteOutcome, type NoteSession } from "./note-session";
import { PdfPage } from "./PdfPage";
import type { Tool } from "./tool";
import { loadPdfJs } from "./pdfjs";
import { nextZoom, stepDensity } from "./render-scale";
import { ReaderToolbar, type GestureNote, type TextSelection } from "./ReaderToolbar";
import { FingerTaps, tapUndoes, type TouchPoint } from "./finger-tap";
import type { MarksByPage, Step } from "./marks-by-page";
import { highlightsOfSelection, selectedText, selectionKey } from "./selection-highlights";
import { selectionAfterChange } from "./text-highlight";
import { useExport } from "./use-export";
import { isTypingIn, isUndoKey } from "./keys";
import { loadFailure, loadingText, type LoadFailure } from "./reader-load";
import { ReaderProblem } from "./ReaderProblem";
import { useMarks } from "./use-marks";
import type { Place } from "@/learn/types";
import { LearnPanel } from "./LearnPanel";
import { glowAt, type GlowTarget } from "./learn";
import { prefersStill } from "./motion";
import { useBreakdown } from "./use-breakdown";

type Props = {
  pdfUrl: string;
  /** Whether the laptop had its copy of the PDF when the page was made, so the PDF won't come from arXiv. */
  pdfStored: boolean;
  marksUrl: string;
  marks: readonly Mark[];
  /** The original on arXiv, always one tap away. */
  arxivUrl: string;
  paperUrl: string;
  /** Where the paper with its marks is downloaded from, and the file's name. */
  exportUrl: string;
  exportName: string;
  /** Where the reader asks for the paper's breakdown, for the Learn panel (ADR 0014). */
  breakdownUrl: string;
  /** The page to open at (a `?page=N` link), scrolled to once the pages are laid out. */
  startPage?: number;
};

/** `known`: pages 1 to `known` have their real size; the rest are sized like page 1 until theirs arrives. */
type Loaded = { doc: PDFDocumentProxy; sizes: PageSize[]; known: number };

/** The widest a page is drawn at zoom 1, in CSS pixels: a comfortable reading width on a laptop. */
const PAGE_MAX_WIDTH = 900;

/** How many pages' sizes are read before the page list is updated with them. */
const SIZE_BATCH = 25;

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
export function PdfReader({ pdfUrl, pdfStored, marksUrl, marks: stored, arxivUrl, paperUrl, exportUrl, exportName, breakdownUrl, startPage }: Props) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failure, setFailure] = useState<LoadFailure>();
  const [attempt, setAttempt] = useState(0);
  const [tool, setTool] = useState<Tool>({ kind: "pen", colour: "ink" });
  const [zoom, setZoom] = useState(1);
  const [columnWidth, setColumnWidth] = useState(0);
  const column = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const density = useDensity();
  const { pages, commit, save, undo, canUndo, state, settle } = useMarks(marksUrl, stored);
  const exporter = useExport(exportUrl, exportName, settle);
  const notes = useNotes(commit, save);
  const sizeOf = useCallback((page: number) => (loaded && page >= 1 && page <= loaded.known ? loaded.sizes[page - 1] : undefined), [loaded]);
  const text = useTextHighlights(tool, pages, commit, sizeOf);
  const breakdown = useBreakdown(breakdownUrl);
  const [learnOpen, setLearnOpen] = useState(false);
  const [glow, setGlow] = useState<GlowTarget>();
  // the key of the last glow found and lit on its page: the panel says "glowing" only for that one
  const [litKey, setLitKey] = useState<number>();

  useEffect(() => {
    let task: PDFDocumentLoadingTask | undefined;
    let gone = false;
    const abort = new AbortController();
    (async () => {
      const res = await fetch(pdfUrl, { signal: abort.signal }).catch(() => undefined);
      if (gone) return;
      if (!res?.ok) return setFailure(loadFailure(res, navigator.onLine));
      // the connection lost part-way through the download is Radar out of reach, not a PDF that can't be read
      const body = await res.arrayBuffer().catch(() => undefined);
      if (gone) return;
      if (!body) return setFailure(loadFailure(undefined, navigator.onLine));
      const data = new Uint8Array(body);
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

  // the sticky toolbar's height, which an open note's editor keeps clear of as it scrolls into view
  useEffect(() => {
    const el = body.current;
    const bar = el?.querySelector(".reader-toolbar");
    if (!el || !bar) return;
    const ro = new ResizeObserver(() => el.style.setProperty("--reader-toolbar-height", `${bar.getBoundingClientRect().height}px`));
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  // A Pencil on iPad Safari would also scroll the page. Its touches say "stylus": stopping them keeps the page still
  // while the pointer events still draw. A finger's touches are left alone, so it scrolls and pinches as usual.
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const stopStylus = (e: TouchEvent) => {
      // a note's marker and its editor take the Pencil's tap as a finger's (and the text box its handwriting)
      if ((e.target as Element | null)?.closest?.(".note-marker, .note-editor")) return;
      if ([...e.changedTouches].some(isStylus)) e.preventDefault();
    };
    el.addEventListener("touchstart", stopStylus, { passive: false });
    el.addEventListener("touchmove", stopStylus, { passive: false });
    return () => {
      el.removeEventListener("touchstart", stopStylus);
      el.removeEventListener("touchmove", stopStylus);
    };
  }, []);

  const gesture = useFingerTaps(column, undo);

  // Cmd-Z or Ctrl-Z undoes the last mark; in a note's text or the header's search box it undoes typing, as in any text box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingIn(e.target as Element | null)) return;
      if (isUndoKey(e)) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  const onZoom = useCallback((direction: 1 | -1) => setZoom((z) => nextZoom(z, direction)), []);
  const pageWidth = Math.round(Math.min(columnWidth, PAGE_MAX_WIDTH) * zoom);
  const pageCount = loaded?.doc.numPages ?? 0;
  const laidOut = pageCount > 0 && pageWidth > 0;

  // a `?page=N` link opens at that page, once the pages are laid out
  const openedAt = useRef(false);
  useEffect(() => {
    if (!laidOut || openedAt.current) return;
    openedAt.current = true;
    if (startPage && startPage > 1 && startPage <= pageCount) showPage(startPage, false);
  }, [laidOut, startPage, pageCount]);

  // a step or term in the Learn panel: its page brought into view, and its passage glowed once the page's text is there.
  // A page beyond the PDF still takes a new key, so an earlier glow isn't taken for this one.
  const onGo = useCallback(
    (place: Place) => {
      setGlow((last) => glowAt(place, last));
      if (place.page >= 1 && place.page <= pageCount) showPage(place.page, true);
    },
    [pageCount],
  );

  const onLearn = useCallback(() => {
    setLearnOpen((open) => !open);
    setGlow(undefined);
  }, []);

  return (
    <div ref={body} className="reader-body">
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
        textSelection={text.selection}
        onHighlightSelection={text.highlightSelection}
        exportState={exporter.state}
        onExport={exporter.start}
        gesture={gesture}
        learnOpen={learnOpen}
        onLearn={onLearn}
      />
      {failure && (
        <ReaderProblem
          failure={failure}
          arxivUrl={arxivUrl}
          onRetry={() => {
            setFailure(undefined);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      <div className="reader-stage" data-learn={(learnOpen && !failure) || undefined}>
        {/* kept while a problem shows, so its width is still measured for a retry */}
        <div ref={column} className="reader-column" hidden={!!failure}>
          {failure ? null : !loaded || pageWidth === 0 ? (
            <div className="reader-loading" aria-busy="true">
              <p>{loadingText(pdfStored)}</p>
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
                  onPlaceNote={notes.place}
                  onOpenNote={notes.open}
                  openNote={notes.session?.note.page === i + 1 ? notes.session.note : undefined}
                  onSelected={text.onSelected}
                  onOpenHighlight={text.open}
                  openHighlightId={text.opened?.page === i + 1 ? text.opened.id : undefined}
                  glow={glow?.page === i + 1 ? glow : undefined}
                  onLit={setLitKey}
                >
                  {text.opened?.page === i + 1 && (
                    <HighlightMenu highlight={text.opened} size={size} onColour={text.recolour} onRemove={text.remove} onClose={text.close} />
                  )}
                  {notes.session?.note.page === i + 1 && (
                    <NoteEditor
                      note={notes.session.note}
                      isNew={!notes.session.original}
                      size={size}
                      saveState={state}
                      onType={notes.type}
                      onClose={notes.close}
                      onDelete={notes.remove}
                    />
                  )}
                </PdfPage>
              ))}
            </div>
          )}
        </div>
        {learnOpen && !failure && <LearnPanel state={breakdown} onGo={onGo} onClose={onLearn} glowing={glow !== undefined && litKey === glow.key} />}
      </div>
    </div>
  );
}

/**
 * Brings a page's top into view, below the toolbar. Gliding there only when it is close and motion is welcome; a far
 * page is jumped to, so the pages between aren't all drawn on the way.
 */
function showPage(page: number, glide: boolean) {
  const el = document.querySelector<HTMLElement>(`.reader-page[data-page="${page}"]`);
  if (!el) return;
  const near = Math.abs(el.getBoundingClientRect().top) < 2 * window.innerHeight;
  el.scrollIntoView({ block: "start", behavior: glide && near && !prefersStill() ? "smooth" : "instant" });
}

const NO_MARKS: readonly Mark[] = [];

/** How long the toolbar says what a two-finger tap did. */
const GESTURE_NOTE_MS = 1_500;

/** Whether a touch is the Pencil's: iPad Safari says so in `touchType`, which TypeScript's DOM types leave out. */
const isStylus = (t: Touch): boolean => (t as Touch & { touchType?: string }).touchType === "stylus";

const touchPoints = (list: TouchList): TouchPoint[] => [...list].map((t) => ({ id: t.identifier, x: t.clientX, y: t.clientY, stylus: isStylus(t) }));

/**
 * A quick tap of two fingers on the pages undoes the last change, as in other note apps; the toolbar says "Undone"
 * for a moment (the gesture note returned). Safari gives a web page no Pencil double-tap or squeeze, so this is the
 * nearest gesture it can see. Read from the touch events without stopping any, so fingers still scroll and pinch
 * (FingerTaps tells those apart). Three fingers would redo, but there is no redo yet. Not while a note is open
 * (tapUndoes).
 */
function useFingerTaps(column: RefObject<HTMLDivElement | null>, undo: () => boolean): GestureNote | undefined {
  const [note, setNote] = useState<GestureNote>();
  const latest = useRef(undo);
  useEffect(() => {
    latest.current = undo;
  }, [undo]);

  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const taps = new FingerTaps();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStart = (e: TouchEvent) => {
      // nothing else on the screen: any touch still remembered ended without the page hearing of it
      if (e.touches.length === e.changedTouches.length) taps.reset();
      taps.down(touchPoints(e.changedTouches), e.timeStamp);
    };
    const onMove = (e: TouchEvent) => taps.move(touchPoints(e.changedTouches));
    const onEnd = (e: TouchEvent) => {
      const fingers = taps.up(touchPoints(e.changedTouches), e.timeStamp, e.type === "touchcancel");
      if (!tapUndoes(fingers, { noteOpen: !!document.querySelector(".note-editor"), typing: isTypingIn(document.activeElement) })) return;
      setNote(latest.current() ? "undone" : "nothing-to-undo");
      clearTimeout(timer);
      timer = setTimeout(() => setNote(undefined), GESTURE_NOTE_MS);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [column]);

  return note;
}

/**
 * The note open in the editor, if any: placing a new one, opening one, typing, closing and deleting (note-session.ts
 * says what each saves and undoes). Opening focuses the text box inside the tap itself, as the iPad opens its
 * keyboard only then.
 */
function useNotes(commit: (step: Step) => void, save: (step: Step) => void) {
  const [session, setSession] = useState<NoteSession | null>(null);
  const current = useRef<NoteSession | null>(null);
  // A tap that closed a note doesn't also place one. Set when a tap closes the editor, cleared as the next tap begins.
  const closedByTap = useRef(false);

  const set = useCallback((next: NoteSession | null) => {
    current.current = next;
    flushSync(() => setSession(next));
  }, []);

  const run = useCallback(
    ({ undoable, quiet }: NoteOutcome) => {
      if (quiet) save(quiet);
      if (undoable) commit(undoable);
    },
    [commit, save],
  );

  // Focused without scrolling: a finger's tap is followed by mouse events at the same spot, and a page scrolled under
  // it would take them on something else and lose the focus. The editor is brought into view once the tap is over.
  // After a note closes from the keyboard or with Delete: its marker if it is still there, otherwise the Note tool,
  // from where the next note is a tap away.
  // Looked for once the page has updated, so a marker on its way out isn't chosen.
  const focusAfter = (id: string) =>
    setTimeout(() => {
      const target = document.querySelector(`[data-note-id="${id}"]`) ?? document.querySelector('[data-tool-button="note"]');
      (target as HTMLElement | null)?.focus();
    }, 0);

  const focusText = () => {
    const box = document.getElementById(NOTE_TEXT_ID) as HTMLTextAreaElement | null;
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
    setTimeout(() => box.closest(".note-editor")?.scrollIntoView({ block: "nearest" }), 0);
  };

  const close = useCallback(
    (refocus: boolean) => {
      const s = current.current;
      if (!s) return;
      if (!refocus) closedByTap.current = true;
      set(null);
      run(closed(s));
      if (refocus) focusAfter(s.note.id);
    },
    [run, set],
  );

  useEffect(() => {
    const onDown = () => void (closedByTap.current = false);
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  const place = useCallback(
    (page: number, [x, y]: [number, number]) => {
      if (closedByTap.current || current.current) return;
      set(newNote({ id: newMarkId(), page, kind: "note", x, y, text: "" }));
      focusText();
    },
    [set],
  );

  const open = useCallback(
    (note: Note) => {
      const was = current.current;
      // already open: a finger's tap that placed a note also clicks the marker that appears under it
      if (was?.note.id === note.id) return;
      if (was) {
        set(null);
        run(closed(was));
      }
      set(openNote(note));
      focusText();
    },
    [run, set],
  );

  const type = useCallback(
    (text: string) => {
      const s = current.current;
      if (!s) return;
      const next = typed(s, text);
      set(next.session);
      run(next.outcome);
    },
    [run, set],
  );

  // the Delete button goes with the editor: focus moves on rather than falling back to the start of the page
  const remove = useCallback(() => {
    const s = current.current;
    if (!s) return;
    set(null);
    run(deleted(s));
    focusAfter(s.note.id);
  }, [run, set]);

  return { session, place, open, type, close, remove };
}

/**
 * Highlighting text: the selection the text tool makes into highlights, and the highlight whose menu is open. The
 * Pencil and the mouse highlight as they let go (PdfPage); a finger's selection waits for a colour from the toolbar.
 */
function useTextHighlights(tool: Tool, pages: MarksByPage, commit: (step: Step, run?: string) => void, sizeOf: (page: number) => PageSize | undefined) {
  const [selection, setSelection] = useState<TextSelection>("none");
  // the selection last found too long for one highlight, while the reader shortens it
  const tooLong = useRef<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // counts the menu's openings: the recolours of one opening undo as one step, so a run of arrow presses is one
  const opening = useRef(0);
  const active = tool.kind === "text";
  // away from the text tool, nothing is selected and no highlight's menu is open
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    setSelection("none");
    setOpenId(null);
  }

  // Whether words are selected, for the toolbar. Away from the text tool the text can't be selected; a selection
  // left from it goes.
  useEffect(() => {
    if (!active) {
      if (selectedText()) document.getSelection()?.removeAllRanges();
      return;
    }
    // a drag of the Pencil or the mouse is highlighted as it ends (PdfPage), so only a finger's selection waits
    const onChange = () => {
      if (document.querySelector("[data-selecting]")) return;
      const range = selectedText();
      setSelection(selectionAfterChange(range ? selectionKey(range) : null, tooLong.current));
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [active]);

  const highlightSelection = useCallback(
    (c: HighlightColour) => {
      const range = selectedText();
      if (!range) return;
      const made = highlightsOfSelection(range, c, sizeOf);
      if (made === "too-many-lines") {
        tooLong.current = selectionKey(range);
        return setSelection("too-many-lines");
      }
      tooLong.current = null;
      document.getSelection()?.removeAllRanges();
      setSelection("none");
      if (made !== "empty") commit({ added: made, removed: [] });
    },
    [commit, sizeOf],
  );

  const onSelected = useCallback(() => {
    if (tool.kind === "text") highlightSelection(tool.colour);
  }, [tool, highlightSelection]);

  const open = useCallback((h: TextHighlight) => {
    document.getSelection()?.removeAllRanges();
    opening.current++;
    setOpenId(h.id);
  }, []);

  // the open highlight as it stands now: a refresh or an undo may have changed or removed it
  const opened = openId ? [...pages.values()].flat().find((m): m is TextHighlight => m.id === openId && isTextHighlight(m)) : undefined;

  const close = useCallback(
    (refocus: boolean) => {
      setOpenId(null);
      if (refocus && openId) document.querySelector<HTMLElement>(`[data-highlight-id="${openId}"]`)?.focus({ preventScroll: true });
    },
    [openId],
  );

  const recolour = useCallback(
    (c: HighlightColour) => {
      if (opened && opened.colour !== c) commit({ added: [{ ...opened, colour: c }], removed: [opened] }, `recolour ${opened.id} ${opening.current}`);
    },
    [commit, opened],
  );

  // the menu goes with the highlight: focus moves to the text tool, from where the next highlight is a drag away
  const remove = useCallback(() => {
    if (!opened) return;
    commit({ added: [], removed: [opened] });
    setOpenId(null);
    // without scrolling: the toolbar sticks to the top, and the page stays where the reader is
    document.querySelector<HTMLElement>('[data-tool-button="text"]')?.focus({ preventScroll: true });
  }, [commit, opened]);

  return { selection, highlightSelection, onSelected, open, opened, close, recolour, remove };
}
