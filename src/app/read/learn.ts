import type { Breakdown, Place } from "@/learn/types";

/**
 * Where the paper's breakdown stands for the Learn panel (ADR 0014): still asking, ready, being made, the last try
 * failed (`why` in plain words), none tried, or Radar out of reach for now.
 */
export type BreakdownState =
  | { status: "asking" }
  | { status: "ready"; breakdown: Breakdown }
  | { status: "making" }
  | { status: "failed"; why: string }
  | { status: "none" }
  | { status: "unreachable" };

/** How long the panel waits before asking again while a breakdown is being made, or Radar can't be reached. */
export const ASK_AGAIN_MS = 5_000;

const isText = (v: unknown): v is string => typeof v === "string";

/** What `/breakdown/<id>` said, as the panel shows it. A reply it can't read counts as Radar out of reach. */
export function breakdownState(ok: boolean, body: unknown): BreakdownState {
  if (!ok || typeof body !== "object" || body === null) return { status: "unreachable" };
  const b = body as Record<string, unknown>;
  if (b.status === "ready" && typeof b.breakdown === "object" && b.breakdown !== null) {
    const breakdown = b.breakdown as Breakdown;
    if (Array.isArray(breakdown.steps) && Array.isArray(breakdown.keyTerms)) return { status: "ready", breakdown };
  }
  if (b.status === "making") return { status: "making" };
  if (b.status === "failed" && isText(b.why)) return { status: "failed", why: b.why };
  if (b.status === "none") return { status: "none" };
  return { status: "unreachable" };
}

/** Whether the panel asks again later: only while the breakdown is on its way or Radar couldn't be asked. */
export const asksAgain = (s: BreakdownState): boolean => s.status === "making" || s.status === "unreachable";

/** What the Learn panel points at on the PDF: a page, and the passage on it to glow. `key` tells two taps apart. */
export type Pointer = { page: number; quote: string; key: number };

/** The pointer for a place, a new key each time so tapping the same step again glows it again. */
export const pointAt = (place: Place, last: Pointer | undefined): Pointer => ({ page: place.page, quote: place.quote, key: (last?.key ?? 0) + 1 });

/** The step a walk through the method shows after Next (+1) or Back (-1), kept within its `count` steps. */
export const stepAfter = (at: number, move: 1 | -1, count: number): number => Math.min(Math.max(at + move, 0), Math.max(count - 1, 0));

/** The page a `?page=N` link opens the reader at, when N is a page of this PDF. */
export function startPage(value: string | string[] | undefined): number | undefined {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}
