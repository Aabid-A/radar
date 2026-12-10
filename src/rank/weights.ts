import type { Weights } from "./rank";

export const WEIGHTS_KEY = "radar.weights";
export const WEIGHT_MIN = -5;
export const WEIGHT_MAX = 5;

const KEYS = ["opportunity", "commercial", "difficulty", "barriers"] as const;

/** Weights read back from the browser, or undefined if missing or not a valid set (so bad stored data falls back to the official ranking). */
export function parseWeights(raw: string | null): Weights | undefined {
  if (!raw) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof v !== "object" || v === null) return undefined;
  const o = v as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const k of KEYS) {
    const n = o[k];
    if (typeof n !== "number" || !Number.isFinite(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) return undefined;
    out[k] = n;
  }
  return out as Weights;
}

export const sameWeights = (a: Weights, b: Weights): boolean => KEYS.every((k) => a[k] === b[k]);
