import type { Breakdown, Place } from "@/learn/types";

/**
 * Where the paper's breakdown stands for the Learn panel (ADR 0014): still asking, ready, being made, the last try
 * failed (`why` in plain words), none tried, or a problem asking: Radar turned the request away (`refused`), answered
 * with an error or a reply it can't read (`error`), or couldn't be reached at all (`unreachable`). `stopped` marks a
 * problem the panel has given up asking about until the page is loaded again.
 */
export type BreakdownState =
  | { status: "asking" }
  | { status: "ready"; breakdown: Breakdown }
  | { status: "making" }
  | { status: "failed"; why: string }
  | { status: "none" }
  | { status: "refused" }
  | { status: "error"; stopped?: boolean }
  | { status: "unreachable"; stopped?: boolean };

/** How long the panel waits before asking again while a breakdown is being made, and before its first retry after a problem. */
export const ASK_AGAIN_MS = 5_000;

/** How many problems in a row the panel asks again after (each wait twice the last) before it stops. */
export const MAX_RETRIES = 4;

const isText = (v: unknown): v is string => typeof v === "string";

/**
 * What `/breakdown/<id>` said, as the panel shows it, from the reply's HTTP status and body. A 4xx is Radar turning
 * the request away; a 5xx, or a reply it can't read, is an error on Radar's side.
 */
export function breakdownState(httpStatus: number, body: unknown): BreakdownState {
  if (httpStatus >= 400 && httpStatus < 500) return { status: "refused" };
  if (httpStatus < 200 || httpStatus >= 300 || typeof body !== "object" || body === null) return { status: "error" };
  const b = body as Record<string, unknown>;
  if (b.status === "ready" && typeof b.breakdown === "object" && b.breakdown !== null) {
    const breakdown = b.breakdown as Breakdown;
    if (Array.isArray(breakdown.steps) && Array.isArray(breakdown.keyTerms)) return { status: "ready", breakdown };
  }
  if (b.status === "making") return { status: "making" };
  if (b.status === "failed" && isText(b.why)) return { status: "failed", why: b.why };
  if (b.status === "none") return { status: "none" };
  return { status: "error" };
}

/**
 * How long until the panel asks again, or undefined to stop. While the breakdown is being made: every ASK_AGAIN_MS.
 * After an error or Radar out of reach (`problems` in a row, counting this one): ASK_AGAIN_MS, then twice as long each
 * time, and no more after MAX_RETRIES. A refusal, or a breakdown ready, failed or never tried, isn't asked about again.
 */
export function nextAsk(state: BreakdownState, problems: number): number | undefined {
  if (state.status === "making") return ASK_AGAIN_MS;
  if (state.status !== "error" && state.status !== "unreachable") return undefined;
  return problems <= MAX_RETRIES ? ASK_AGAIN_MS * 2 ** (problems - 1) : undefined;
}

/** What the Learn panel glows on the PDF: a page, and the passage on it. `key` tells two taps apart. */
export type GlowTarget = { page: number; quote: string; key: number };

/** The glow target for a place, a new key each time so tapping the same step again glows it again. */
export const glowAt = (place: Place, last: GlowTarget | undefined): GlowTarget => ({ page: place.page, quote: place.quote, key: (last?.key ?? 0) + 1 });

/** The step a walk through the method shows after Next (+1) or Back (-1), kept within its `count` steps. */
export const stepAfter = (at: number, move: 1 | -1, count: number): number => Math.min(Math.max(at + move, 0), Math.max(count - 1, 0));
