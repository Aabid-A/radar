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
