import { INDUSTRIES, type Industry } from "@/config/industries";
import type { Paper } from "@/sources/arxiv/types";
import { toCsv } from "./csv";

export const SAMPLE_SIZE = 30;
export const TO_RATE_HEADER = ["id", "title", "abstract", "link"];

/**
 * Pick `size` papers spread across industries, newest first within each, taking
 * one industry at a time. A paper in several industries is used once. Papers in
 * `exclude` (already rated) are never picked. Deterministic for the same input.
 */
export function samplePapers(papers: Paper[], exclude: ReadonlySet<string>, size = SAMPLE_SIZE): Paper[] {
  const queues = (Object.keys(INDUSTRIES) as Industry[]).map((industry) =>
    papers
      .filter((p) => !exclude.has(p.id) && p.categories.some((c) => (INDUSTRIES[industry] as readonly string[]).includes(c)))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)),
  );
  const picked = new Map<string, Paper>();
  while (picked.size < size && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      while (q[0] && picked.has(q[0].id)) q.shift();
      const next = q.shift();
      if (next && picked.size < size) picked.set(next.id, next);
    }
  }
  return [...picked.values()];
}

export function toRateCsv(papers: Paper[]): string {
  return toCsv([TO_RATE_HEADER, ...papers.map((p) => [p.id, p.title, p.abstract.replace(/\s+/g, " ").trim(), p.absUrl])]);
}
