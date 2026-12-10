/**
 * A reader's mix: one point on a square pad that sets all four ranking weights at once.
 * Corners: top left more opportunity, top right more commercial potential, bottom left
 * easier to build, bottom right fewer barriers. Between corners the weights blend
 * (bilinear), so the point is always a whole mix that sums to the same strength.
 */
import type { Weights } from "./rank";

/** Position on the pad, whole numbers from 0 (left/top) to 100 (right/bottom). */
export type Mix = { x: number; y: number };

export const MIX_KEY = "radar.mix";

/** Total weight a mix spreads across the four attributes (the range the old sliders used). */
const STRENGTH = 5;

/** Distance (pad units) within which a dragged point snaps onto a preset. */
export const SNAP_RADIUS = 4;

export const MIX_AXES = [
  { key: "opportunity", label: "Opportunity" },
  { key: "commercial", label: "Commercial" },
  { key: "ease", label: "Easy to build" },
  { key: "lowBarriers", label: "Low barriers" },
] as const;

export type Shares = Record<(typeof MIX_AXES)[number]["key"], number>;

/** Where a set of weights sits on the pad: the official ranking's point. */
export function weightsToMix(w: Weights): Mix {
  const parts = [Math.max(0, w.opportunity), Math.max(0, w.commercial), Math.max(0, -w.difficulty), Math.max(0, -w.barriers)];
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  return { x: Math.round(((parts[1]! + parts[3]!) / total) * 100), y: Math.round(((parts[2]! + parts[3]!) / total) * 100) };
}

function corners({ x, y }: Mix): [number, number, number, number] {
  const u = x / 100;
  const v = y / 100;
  return [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
}

/** The ranking weights for a point. Lower difficulty and barriers count in a paper's favour. */
export function mixToWeights(mix: Mix): Weights {
  const [tl, tr, bl, br] = corners(mix);
  return { opportunity: STRENGTH * tl, commercial: STRENGTH * tr, difficulty: -STRENGTH * bl, barriers: -STRENGTH * br };
}

/** Each attribute's share of the mix in whole percent, summing to 100. */
export function mixShares(mix: Mix): Shares {
  const raw = corners(mix).map((c) => c * 100);
  const pct = raw.map(Math.floor);
  // Hand the rounding remainder to the largest fractions so the total is exactly 100.
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  const missing = 100 - pct.reduce((a, b) => a + b, 0);
  for (let k = 0; k < missing; k++) pct[order[k]![1]]! += 1;
  return { opportunity: pct[0]!, commercial: pct[1]!, ease: pct[2]!, lowBarriers: pct[3]! };
}

/** A short name for a mix: "Mostly easy to build", or the top two when they are close. */
export function describeMix(shares: Shares): string {
  const [first, second] = MIX_AXES.map((a) => [shares[a.key], a.label] as const).sort((a, b) => b[0] - a[0]);
  if (first![0] - second![0] < 8) return `${first![1]} and ${second![1].toLowerCase()}`;
  return `Mostly ${first![1].toLowerCase()}`;
}

const clamp = (n: number): number => Math.min(100, Math.max(0, Math.round(n)));

export const sameMix = (a: Mix, b: Mix): boolean => a.x === b.x && a.y === b.y;

/** A point kept on the pad, moved onto the nearest of `points` if within SNAP_RADIUS. */
export function snapMix(mix: Mix, points: readonly Mix[]): Mix {
  const m = { x: clamp(mix.x), y: clamp(mix.y) };
  const near = points.find((p) => Math.hypot(p.x - m.x, p.y - m.y) <= SNAP_RADIUS);
  return near ? { ...near } : m;
}

/** "43,29" (the URL and stored form) back to a mix; undefined for anything else. */
export function parseMix(raw: string | null | undefined): Mix | undefined {
  const m = /^(\d{1,3}),(\d{1,3})$/.exec(raw ?? "");
  if (!m) return undefined;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return x <= 100 && y <= 100 ? { x, y } : undefined;
}

export const formatMix = (mix: Mix): string => `${mix.x},${mix.y}`;

/** Starting points on the pad. "official" stands for the published ranking, wherever it sits. */
export const PRESETS = [
  { id: "official", name: "Official" },
  { id: "balanced", name: "Balanced", mix: { x: 50, y: 50 } },
  { id: "big-bets", name: "Big bets", mix: { x: 8, y: 8 } },
  { id: "commercial", name: "Commercial", mix: { x: 92, y: 10 } },
  { id: "quick-wins", name: "Quick wins", mix: { x: 50, y: 92 } },
] as const satisfies readonly { id: string; name: string; mix?: Mix }[];

export type PresetPoint = { id: string; name: string; mix: Mix };

/** Presets with the official one placed at the official weights' point. */
export function presetPoints(official: Weights): PresetPoint[] {
  return PRESETS.map((p) => ({ id: p.id, name: p.name, mix: "mix" in p ? { ...p.mix } : weightsToMix(official) }));
}
