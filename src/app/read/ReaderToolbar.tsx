"use client";

import { memo, useRef, type ReactNode } from "react";
import { MARK_COLOURS, type HighlightColour, type MarkColour, type StrokeKind } from "@/pdf/marks";
import type { Tool } from "./tool";
import { ZOOM_STEPS } from "./render-scale";
import type { SaveState } from "./marks-saver";
import type { ExportState } from "./use-export";
import { LEARN_PANEL_ID } from "./LearnPanel";

type Props = {
  tool: Tool;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  canUndo: boolean;
  zoom: number;
  onZoom: (direction: 1 | -1) => void;
  saveState: SaveState;
  arxivUrl: string;
  paperUrl: string;
  disabled: boolean;
  /** False when the PDF couldn't be loaded: only the ways out stay, back to the paper and to arXiv. */
  showTools: boolean;
  /** With the text tool: whether words are selected (a finger's long press), or too many lines for one highlight. */
  textSelection: TextSelection;
  /** Highlights the selected words in a colour: a colour picked while words are selected. */
  onHighlightSelection: (colour: HighlightColour) => void;
  exportState: ExportState;
  /** Downloads the paper with its marks drawn in. */
  onExport: () => void;
  /** What a gesture just did, said in place of the status for a moment. */
  gesture?: GestureNote;
  /** Whether the Learn panel is open beside the pages; the Learn button opens and closes it. */
  learnOpen: boolean;
  onLearn: () => void;
};

export type TextSelection = "none" | "selected" | "too-many-lines";

const COLOUR_NAMES: Record<MarkColour, string> = { ink: "Black", red: "Red", blue: "Blue", yellow: "Yellow", green: "Green", pink: "Pink" };

/** The tools, in toolbar order. A new kind of mark adds an entry here. */
const TOOLS: { kind: Tool["kind"]; label: string; icon: ReactNode }[] = [
  { kind: "pen", label: "Pen", icon: <path d="M4 20l1.5-5L16 4.5a2.1 2.1 0 013 3L8.5 18 4 20zM14 6.5l3 3" /> },
  { kind: "highlighter", label: "Highlighter", icon: <path d="M9 15l-3 3H3l3-3m3 0l-3-3 8-8 6 6-8 8-3-3zm-6 6h18" /> },
  { kind: "text", label: "Highlight text", icon: <path d="M5 7V5h10v2M10 5v10M7.5 15h5M4 19.5h16" /> },
  { kind: "note", label: "Note", icon: <path d="M5 4h14a1 1 0 011 1v10l-5 5H5a1 1 0 01-1-1V5a1 1 0 011-1zM15 20v-4a1 1 0 011-1h4M8 9h8M8 12.5h5" /> },
  { kind: "eraser", label: "Eraser", icon: <path d="M8 20h12M5.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 19H8.5l-3-3a2 2 0 010-.5zM10 11l5 5" /> },
];

/**
 * What the status says: `short` on a wide screen; `narrow`, where given, below a wide laptop (or with `narrowOnIpad`
 * only at the iPad's width and below, where `short` fits beside the tools at 1024), so it stays on one line; `more` (with `short`) said to a screen reader and in the mouse's tooltip.
 */
type Status = { short: string; narrow?: string; more?: string; narrowOnIpad?: boolean };

/** The most characters a status shows at the iPad's width: what fits on one line beside the text tool's colours at 820. */
export const NARROW_STATUS_CHARS = 10;

const SAVE_TEXT: Record<SaveState, Status> = {
  saved: { short: "Saved" },
  saving: { short: "Saving" },
  retrying: { short: "Not saved yet", narrow: "Not saved", more: "marks save once the laptop can be reached" },
  refused: { short: "Some not saved", narrow: "Part saved", more: "the laptop refused some marks" },
};

/**
 * An export that failed, said where the save status is: it takes its place for a while. An export under way shows on
 * the Export button itself, and the save status stays.
 */
const EXPORT_TEXT: Record<Exclude<ExportState, "idle" | "exporting">, Status> = {
  unsaved: { short: "Not exported", narrow: "Not ready", more: "some marks haven't reached the laptop yet, try again in a moment" },
  locked: { short: "PDF locked", more: "this PDF is encrypted, so marks can't be written into it; your marks are kept in Radar" },
  unreadable: {
    short: "PDF can't be read",
    narrow: "Unreadable",
    more: "the laptop couldn't read this PDF to write the marks into it; your marks are kept in Radar",
  },
  "no-copy": {
    short: "No PDF copy",
    narrow: "No PDF",
    more: "the laptop has no copy of this PDF and couldn't fetch one from arXiv, try again later; your marks are kept in Radar",
  },
  failed: { short: "Export failed", narrow: "No export", more: "the laptop couldn't be reached or couldn't make the file" },
};

/** What a gesture did, said where the save status is for a moment (PdfReader): an undo by a two-finger tap. */
export type GestureNote = "undone" | "nothing-to-undo";

const GESTURE_TEXT: Record<GestureNote, Status> = {
  undone: { short: "Undone" },
  "nothing-to-undo": { short: "Nothing to undo", narrow: "Nothing", narrowOnIpad: true },
};

/**
 * The status the toolbar shows: what a gesture just did, for a moment; an export's failure while it is said; otherwise
 * whether the marks are saved.
 */
export function statusText(saveState: SaveState, exportState: ExportState, gesture?: GestureNote): Status {
  if (gesture) return GESTURE_TEXT[gesture];
  return exportState === "idle" || exportState === "exporting" ? SAVE_TEXT[saveState] : EXPORT_TEXT[exportState];
}

/** What the text tool asks for next. Short, so it fits beside the colours where there is room; always said aloud. */
const TEXT_HINT: Record<TextSelection, string> = {
  none: "Drag across words to highlight",
  selected: "Pick a colour to highlight",
  "too-many-lines": "Too long for one highlight",
};

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/**
 * The reader's toolbar: back to the paper, the marking tools and their colours, undo, zoom, whether the marks are
 * saved, Learn (the paper's breakdown beside the pages), Export (the marked-up copy), and the original on arXiv. Sticks to the top of the screen while the pages
 * scroll.
 */
export const ReaderToolbar = memo(function ReaderToolbar({
  tool,
  onTool,
  onUndo,
  canUndo,
  zoom,
  onZoom,
  saveState,
  arxivUrl,
  paperUrl,
  disabled,
  showTools,
  textSelection,
  onHighlightSelection,
  exportState,
  onExport,
  gesture,
  learnOpen,
  onLearn,
}: Props) {
  // the colour each tool starts with, kept when the reader switches tools and back
  const lastColour = useRef<{ pen: MarkColour; highlighter: MarkColour; text: HighlightColour }>({ pen: "ink", highlighter: "yellow", text: "yellow" });
  const pick = (kind: Tool["kind"]) => {
    if (kind === "eraser" || kind === "note") onTool({ kind });
    else if (kind === "text") onTool({ kind, colour: lastColour.current.text });
    else onTool({ kind, colour: lastColour.current[kind] });
  };
  const pickColour = (colour: MarkColour) => {
    if (tool.kind === "text") {
      const c = colour as HighlightColour;
      lastColour.current.text = c;
      onTool({ kind: "text", colour: c });
      // a colour picked while words are selected highlights them in it
      if (textSelection === "selected") onHighlightSelection(c);
    } else if (tool.kind === "pen" || tool.kind === "highlighter") {
      lastColour.current[tool.kind] = colour;
      onTool({ kind: tool.kind, colour });
    }
  };
  const exporting = exportState === "exporting";
  const exportFailed = exportState === "idle" || exporting ? undefined : exportState;
  const status = statusText(saveState, exportState, gesture);
  const colourKind: StrokeKind | undefined = tool.kind === "pen" ? "pen" : tool.kind === "highlighter" || tool.kind === "text" ? "highlighter" : undefined;
  return (
    <div className="reader-toolbar" role="toolbar" aria-label="Reader tools">
      <a className="reader-tool reader-back" href={paperUrl}>
        <Icon>
          <path d="M15 5l-7 7 7 7" />
        </Icon>
        <span>Paper</span>
      </a>

      {showTools && (
        <>
          <div className="reader-group" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button
                key={t.kind}
                type="button"
                role="radio"
                aria-checked={tool.kind === t.kind}
                className="reader-tool"
                data-tool-button={t.kind}
                onClick={() => pick(t.kind)}
                disabled={disabled}
                title={t.label}
              >
                <Icon>{t.icon}</Icon>
                <span className="visually-hidden">{t.label}</span>
              </button>
            ))}
          </div>

          {/* shown only where it fits on the toolbar's row: otherwise it wraps out of sight in its slot */}
          {tool.kind === "note" && (
            <div className="reader-hint-slot">
              <p className="reader-hint">Tap the page to pin a note</p>
            </div>
          )}

          {colourKind && tool.kind !== "eraser" && tool.kind !== "note" && (
            <div
              className="reader-group reader-colours"
              role="radiogroup"
              aria-label={tool.kind === "text" ? "Text highlight colour" : `${tool.kind === "pen" ? "Pen" : "Highlighter"} colour`}
              data-ready={(tool.kind === "text" && textSelection === "selected") || undefined}
            >
              {MARK_COLOURS[colourKind].map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={tool.colour === c}
                  className="reader-tool reader-swatch"
                  // Taken as the press begins, while the words are still selected: the iPad lets go of a selection
                  // as a tap elsewhere ends. The mouse's press mustn't clear it either.
                  onPointerDown={(e) => {
                    if (tool.kind !== "text" || textSelection !== "selected" || (e.pointerType === "mouse" && e.button !== 0)) return;
                    e.preventDefault();
                    pickColour(c);
                  }}
                  onClick={() => pickColour(c)}
                  disabled={disabled}
                  title={tool.kind === "text" && textSelection === "selected" ? `Highlight in ${COLOUR_NAMES[c].toLowerCase()}` : COLOUR_NAMES[c]}
                >
                  <span className={`reader-swatch-dot swatch-${c}`} aria-hidden="true" />
                  <span className="visually-hidden">{COLOUR_NAMES[c]}</span>
                </button>
              ))}
            </div>
          )}

          {tool.kind === "text" && (
            <div className="reader-hint-slot">
              <p className="reader-hint" data-state={textSelection} role="status">
                {TEXT_HINT[textSelection]}
              </p>
            </div>
          )}

          <button type="button" className="reader-tool" onClick={onUndo} disabled={disabled || !canUndo} title="Undo">
            <Icon>
              <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11" />
            </Icon>
            <span className="visually-hidden">Undo</span>
          </button>

          <div className="reader-group reader-zoom" aria-label="Zoom" role="group">
            <button type="button" className="reader-tool" onClick={() => onZoom(-1)} disabled={disabled || zoom <= ZOOM_STEPS[0]} title="Zoom out">
              <Icon>
                <path d="M5 12h14" />
              </Icon>
              <span className="visually-hidden">Zoom out</span>
            </button>
            <span className="reader-zoom-level" aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button type="button" className="reader-tool" onClick={() => onZoom(1)} disabled={disabled || zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]!} title="Zoom in">
              <Icon>
                <path d="M5 12h14M12 5v14" />
              </Icon>
              <span className="visually-hidden">Zoom in</span>
            </button>
          </div>

          <p className="reader-save" data-state={gesture ?? (exportFailed ? `export-${exportFailed}` : saveState)} role="status" data-narrow={status.narrowOnIpad ? "ipad" : undefined} title={status.more && `${status.short}: ${status.more}`}>
            {/* the full words, hidden but still said where the narrow ones show */}
            <span className={status.narrow ? "reader-save-wide" : undefined}>{status.short}</span>
            {status.narrow && (
              <span aria-hidden="true" className="reader-save-narrow">
                {status.narrow}
              </span>
            )}
            {status.more && <span className="visually-hidden">: {status.more}</span>}
          </p>

          <button
            type="button"
            className="reader-tool reader-learn"
            onClick={onLearn}
            aria-expanded={learnOpen}
            aria-controls={learnOpen ? LEARN_PANEL_ID : undefined}
            title={learnOpen ? "Close Learn" : "Learn this paper"}
          >
            <Icon>
              <path d="M12 6.5C10 5 7 4.5 4 5.5v13c3-1 6-.5 8 1 2-1.5 5-2 8-1v-13c-3-1-6-.5-8 1zM12 6.5v13" />
            </Icon>
            <span className="reader-learn-label">Learn</span>
          </button>

          <button
            type="button"
            className="reader-tool reader-export"
            onClick={onExport}
            disabled={disabled || exporting}
            aria-busy={exporting}
            title={exporting ? "Exporting PDF with marks" : "Export PDF with marks"}
          >
            <span className="reader-export-label">{exporting ? "Exporting" : "Export"}</span>
            {exporting ? (
              <svg className="reader-icon reader-export-progress" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="12" r="8" className="reader-export-track" />
                <path d="M12 4a8 8 0 018 8" />
              </svg>
            ) : (
              <Icon>
                <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 15v4a1 1 0 001 1h12a1 1 0 001-1v-4" />
              </Icon>
            )}
            <span className="visually-hidden"> PDF with marks</span>
          </button>
        </>
      )}

      <a className="reader-tool reader-arxiv" href={arxivUrl} target="_blank" rel="noopener noreferrer" title="arXiv PDF">
        <span className="reader-arxiv-label">arXiv PDF</span>
        <Icon>
          <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
        </Icon>
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    </div>
  );
});
