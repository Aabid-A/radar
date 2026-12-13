"use client";

import { memo, useRef, type ReactNode } from "react";
import { MARK_COLOURS, type MarkColour, type StrokeKind } from "@/pdf/marks";
import type { Tool } from "./PdfPage";
import { ZOOM_STEPS } from "./render-scale";
import type { SaveState } from "./marks-saver";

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
};

const COLOUR_NAMES: Record<MarkColour, string> = { ink: "Black", red: "Red", blue: "Blue", yellow: "Yellow", green: "Green", pink: "Pink" };

/** The tools, in toolbar order. A new kind of mark adds an entry here. */
const TOOLS: { kind: Tool["kind"]; label: string; icon: ReactNode }[] = [
  { kind: "pen", label: "Pen", icon: <path d="M4 20l1.5-5L16 4.5a2.1 2.1 0 013 3L8.5 18 4 20zM14 6.5l3 3" /> },
  { kind: "highlighter", label: "Highlighter", icon: <path d="M9 15l-3 3H3l3-3m3 0l-3-3 8-8 6 6-8 8-3-3zm-6 6h18" /> },
  { kind: "note", label: "Note", icon: <path d="M5 4h14a1 1 0 011 1v10l-5 5H5a1 1 0 01-1-1V5a1 1 0 011-1zM15 20v-4a1 1 0 011-1h4M8 9h8M8 12.5h5" /> },
  { kind: "eraser", label: "Eraser", icon: <path d="M8 20h12M5.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 19H8.5l-3-3a2 2 0 010-.5zM10 11l5 5" /> },
];

/** Short, so the toolbar keeps to one row; the rest is said to a screen reader and in the mouse's tooltip. */
const SAVE_TEXT: Record<SaveState, { short: string; more?: string }> = {
  saved: { short: "Saved" },
  saving: { short: "Saving" },
  retrying: { short: "Not saved yet", more: "marks save once the laptop can be reached" },
  refused: { short: "Some not saved", more: "the laptop refused some marks" },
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
 * saved, and the original on arXiv. Sticks to the top of the screen while the pages scroll.
 */
export const ReaderToolbar = memo(function ReaderToolbar({ tool, onTool, onUndo, canUndo, zoom, onZoom, saveState, arxivUrl, paperUrl, disabled, showTools }: Props) {
  // the colour each stroke starts with, kept when the reader switches tools and back
  const lastColour = useRef<Record<StrokeKind, MarkColour>>({ pen: "ink", highlighter: "yellow" });
  const pick = (kind: Tool["kind"]) => onTool(kind === "eraser" || kind === "note" ? { kind } : { kind, colour: lastColour.current[kind] });
  const pickColour = (colour: MarkColour) => {
    if (tool.kind === "eraser" || tool.kind === "note") return;
    lastColour.current[tool.kind] = colour;
    onTool({ kind: tool.kind, colour });
  };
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

          {(tool.kind === "pen" || tool.kind === "highlighter") && (
            <div className="reader-group" role="radiogroup" aria-label={`${tool.kind === "pen" ? "Pen" : "Highlighter"} colour`}>
              {MARK_COLOURS[tool.kind].map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={tool.colour === c}
                  className="reader-tool reader-swatch"
                  onClick={() => pickColour(c)}
                  disabled={disabled}
                  title={COLOUR_NAMES[c]}
                >
                  <span className={`reader-swatch-dot swatch-${c}`} aria-hidden="true" />
                  <span className="visually-hidden">{COLOUR_NAMES[c]}</span>
                </button>
              ))}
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

          <p className="reader-save" data-state={saveState} role="status" title={SAVE_TEXT[saveState].more}>
            {SAVE_TEXT[saveState].short}
            {SAVE_TEXT[saveState].more && <span className="visually-hidden">: {SAVE_TEXT[saveState].more}</span>}
          </p>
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
