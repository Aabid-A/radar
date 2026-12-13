"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { MARK_COLOURS, type HighlightColour, type PageSize, type TextHighlight } from "@/pdf/marks";
import { nextRadio } from "./keys";
import { menuSpot } from "./text-highlight";

type Props = {
  highlight: TextHighlight;
  size: PageSize;
  onColour: (colour: HighlightColour) => void;
  onRemove: () => void;
  /** `refocus`: closed from the keyboard, so focus goes back to the highlight. */
  onClose: (refocus: boolean) => void;
};

const COLOUR_NAMES: Record<HighlightColour, string> = { yellow: "Yellow", green: "Green", pink: "Pink" };

/** The menu's height, and the page's width on screen, in CSS pixels: they place it in page units (menuSpot). */
type Measure = { menu: number; page: number; gap: number; margin: number; visibleTop: number; visibleBottom: number };

/**
 * The part of a page on screen below the sticky toolbar, in CSS pixels from the page's top: where the menu can open
 * without the page being scrolled to it.
 */
function visiblePart(page: HTMLElement, style: CSSStyleDeclaration): { visibleTop: number; visibleBottom: number } {
  const box = page.getBoundingClientRect();
  const vv = window.visualViewport;
  const screenTop = vv?.offsetTop ?? 0;
  const screenBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  // the toolbar sticks to the top of the screen at its measured height (PdfReader sets it); above the page otherwise
  const toolbar = px(style, "--reader-toolbar-height");
  return { visibleTop: Math.max(screenTop, toolbar) - box.top, visibleBottom: screenBottom - box.top };
}

const px = (style: CSSStyleDeclaration, name: string) => parseFloat(style.getPropertyValue(name)) || 0;

/**
 * A tapped highlight's menu: its colour, and Remove. On the page below the highlight's lowest line, or above its
 * highest where there is no room below, so it doesn't cover the highlight; always on the page, and scrolling with it.
 * It opens in the part of the page on screen below the toolbar: placed there, never scrolled to, so the page stays
 * still under a lifting finger. A tap on a highlight selects no text, so the iPad's own menu for a
 * selection never opens beside it. The colours are a radio group: the arrow keys move between them. Escape or a tap
 * anywhere else closes it.
 */
export function HighlightMenu({ highlight, size, onColour, onRemove, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // the current colour takes the focus, without scrolling the page under a finger that is still lifting
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [highlight.id]);

  // its size against the page's, and the part of the page on screen, measured before it shows (as each highlight
  // opens) and again as the page is zoomed
  const [measure, setMeasure] = useState<Measure>();
  useLayoutEffect(() => {
    const el = menu.current;
    const page = el?.parentElement;
    if (!el || !page) return;
    const read = () => {
      const style = getComputedStyle(el);
      const next: Measure = { menu: el.offsetHeight, page: page.clientWidth, gap: px(style, "--highlight-menu-gap"), margin: px(style, "--s2"), ...visiblePart(page, style) };
      setMeasure((m) => (m && (Object.keys(next) as (keyof Measure)[]).every((k) => m[k] === next[k]) ? m : next));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(page);
    return () => ro.disconnect();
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

  const unit = measure && measure.page > 0 ? size.width / measure.page : 0;
  const spot = menuSpot(highlight, size, {
    height: (measure?.menu ?? 0) * unit,
    gap: (measure?.gap ?? 0) * unit,
    margin: (measure?.margin ?? 0) * unit,
    visible: measure && { top: measure.visibleTop * unit, bottom: measure.visibleBottom * unit },
  });
  const style = { "--menu-x": `${(100 * spot.x) / size.width}%`, "--menu-top": `${(100 * spot.top) / size.height}%` } as CSSProperties;

  // the colours as a radio group: an arrow key picks the next colour and moves the focus to it
  const colours = MARK_COLOURS.highlighter;
  const onColourKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = nextRadio(e.key, colours.indexOf(highlight.colour), colours.length);
    if (to === undefined) return;
    e.preventDefault();
    onColour(colours[to]!);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };

  return (
    <div
      ref={menu}
      className="highlight-menu"
      data-side={spot.side}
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
      <div className="highlight-menu-colours" role="radiogroup" aria-label="Colour" onKeyDown={onColourKey}>
        {colours.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={highlight.colour === c}
            tabIndex={highlight.colour === c ? 0 : -1}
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
