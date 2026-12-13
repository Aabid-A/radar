import type { PageSize } from "@/pdf/marks";

/** iPad Safari refuses a canvas over about 16.7 million pixels; staying well under also keeps memory low. */
export const MAX_CANVAS_PIXELS = 10_000_000;

/**
 * The scale to render a PDF page at, so each canvas pixel is one screen pixel: the page's width on screen in CSS
 * pixels, times the screen's density (devicePixelRatio, times the pinch zoom). Capped at `maxPixels`.
 */
export function renderScale(page: PageSize, cssWidth: number, density: number, maxPixels = MAX_CANVAS_PIXELS): number {
  const scale = (cssWidth / page.width) * density;
  const pixels = page.width * scale * page.height * scale;
  return pixels > maxPixels ? Math.sqrt(maxPixels / (page.width * page.height)) : scale;
}

/** The density in steps of a quarter, so small pinch moves don't redraw every page. Never below 1. */
export const stepDensity = (density: number): number => Math.max(1, Math.round(density * 4) / 4);

/** The zoom steps the toolbar moves through; 1 fits the page to the reading column. */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3] as const;

/** The next zoom step in `direction` (1 in, -1 out) from `zoom`, staying at the ends. */
export function nextZoom(zoom: number, direction: 1 | -1): number {
  if (direction === 1) return ZOOM_STEPS.find((z) => z > zoom + 1e-9) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 1e-9) ?? ZOOM_STEPS[0];
}

/** A rectangle in CSS pixels. */
export type Box = { left: number; top: number; width: number; height: number };

/** Whether the whole-page canvas falls short of one canvas pixel per screen pixel (it hit the cap). */
export const needsDetail = (page: PageSize, cssWidth: number, density: number, maxPixels = MAX_CANVAS_PIXELS): boolean =>
  renderScale(page, cssWidth, density, maxPixels) < (cssWidth / page.width) * density - 1e-9;

/**
 * The part of a page to draw again at full sharpness when zoomed past the cap: where the page and the visible area
 * overlap, widened by `margin` of the visible size on each side so a short scroll stays sharp, kept under
 * `maxPixels` at `density`. In CSS pixels from the page's top-left corner; undefined when none of the page shows.
 */
export function detailArea(page: Box, visible: Box, density: number, margin = 0.25, maxPixels = MAX_CANVAS_PIXELS): Box | undefined {
  let mx = visible.width * margin;
  let my = visible.height * margin;
  // a smaller margin before ever going below full sharpness
  const fits = () => (visible.width + 2 * mx) * (visible.height + 2 * my) * density * density <= maxPixels;
  while (!fits() && (mx > 1 || my > 1)) {
    mx /= 2;
    my /= 2;
  }
  const left = Math.max(page.left, visible.left - mx);
  const top = Math.max(page.top, visible.top - my);
  const right = Math.min(page.left + page.width, visible.left + visible.width + mx);
  const bottom = Math.min(page.top + page.height, visible.top + visible.height + my);
  if (right <= left || bottom <= top) return undefined;
  return { left: Math.floor(left - page.left), top: Math.floor(top - page.top), width: Math.ceil(right - left), height: Math.ceil(bottom - top) };
}
