"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { MARK_COLOURS, type HighlightColour, type PageSize, type TextHighlight } from "@/pdf/marks";

type Props = {
  highlight: TextHighlight;
  /** The line it was opened from: the menu sits next to it. */
  line: number;
  size: PageSize;
  onColour: (colour: HighlightColour) => void;
  onRemove: () => void;
  /** `refocus`: closed from the keyboard, so focus goes back to the highlight. */
  onClose: (refocus: boolean) => void;
};

const COLOUR_NAMES: Record<HighlightColour, string> = { yellow: "Yellow", green: "Green", pink: "Pink" };

/** A highlight tapped in the lower part of a page opens its menu above the line tapped; higher up, below it. */
const OPENS_BELOW_UNTIL = 0.8;

/**
 * A tapped highlight's menu: its colour, and Remove. On the page beside the highlight, scrolling with it. A tap on a
 * highlight selects no text, so the iPad's own menu for a selection never opens beside it. Escape or a tap anywhere
 * else closes it.
 */
export function HighlightMenu({ highlight, line, size, onColour, onRemove, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // the current colour takes the focus, without scrolling the page under a finger that is still lifting
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [highlight.id]);

  // a tap or click anywhere else closes it; a finger that scrolls or pinches (a cancelled pointer) leaves it open
  useEffect(() => {
    let down: number | undefined;
    const outside = (e: Event) => !(e.target as Element | null)?.closest?.(".highlight-menu");
    const onDown = (e: PointerEvent) => void (down = outside(e) ? e.pointerId : undefined);
    const onUp = (e: PointerEvent) => {
      if (down === e.pointerId && outside(e)) close.current(false);
      down = undefined;
    };
    const onCancel = () => void (down = undefined);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onCancel, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onCancel, true);
    };
  }, []);

  const anchor = highlight.rects[Math.min(line, highlight.rects.length - 1)]!;
  const below = (anchor[1] + anchor[3]) / size.height < OPENS_BELOW_UNTIL;
  const style = {
    "--menu-x": `${(100 * (anchor[0] + anchor[2] / 2)) / size.width}%`,
    "--menu-y": `${(100 * (below ? anchor[1] + anchor[3] : anchor[1])) / size.height}%`,
  } as CSSProperties;

  return (
    <div
      ref={menu}
      className="highlight-menu"
      data-side={below ? "below" : "above"}
      style={style}
      role="group"
      aria-label={`Highlight on page ${highlight.page}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose(true);
        }
      }}
    >
      <div className="highlight-menu-colours" role="radiogroup" aria-label="Colour">
        {MARK_COLOURS.highlighter.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={highlight.colour === c}
            className="reader-tool reader-swatch"
            title={COLOUR_NAMES[c]}
            onClick={() => onColour(c)}
          >
            <span className={`reader-swatch-dot swatch-${c}`} aria-hidden="true" />
            <span className="visually-hidden">{COLOUR_NAMES[c]}</span>
          </button>
        ))}
      </div>
      <span className="highlight-menu-rule" aria-hidden="true" />
      <button type="button" className="reader-tool highlight-menu-remove" onClick={onRemove}>
        <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 10.5v5.5M13.5 10.5v5.5" />
        </svg>
        <span>Remove</span>
      </button>
    </div>
  );
}
