import { categoriesFor } from "@/config/industries";
import { isQuotaError, ModelSetupError } from "@/judge/model";
import { BREAKDOWN_CONFIG } from "@/learn/breakdown-config";
import { explainPaper, type ExplainDeps } from "@/learn/explain";
import { combinedScore, tieOrder } from "@/rank/rank";
import type { Item } from "@/store/types";
import { FAILURES_IN_A_ROW } from "./judge-papers";

/**
 * `waiting` counts judged papers in today's industries still without a breakdown after the run. `quotes` counts the
 * steps and key terms of the breakdowns made, and how many of them point at a passage found on its page.
 */
export type ExplainSummary = { explained: number; skipped: number; waiting: number; quotaReached: boolean; quotes: { found: number; of: number } };

/** Best first: the order of the official ranking, on the default weights. */
const bestFirst = (items: Item[]) =>
  items
    .map((item) => ({ ...item, combined: combinedScore(item.judged) }))
    .sort((a, b) => b.combined - a.combined || tieOrder(a, b));

/**
 * Give judged papers their breakdowns (ADR 0014), best scores first, one at a time, keeping each as it goes. Papers
 * that have one are never sent again. Without `paperIds`, only papers in today's industries; with them, just those
 * papers, judged ones only. At most `limit` papers (config by default).
 *
 * As with judging, a spent quota is a normal end: the pass stops at the first quota error and the rest wait for the next
 * run. A paper with no PDF or no text is skipped without a call. One whose answer fails the schema twice is skipped and
 * tried again next run. Model failures in a row, or a setup problem, fail the pass.
 */
export async function explainPapers(deps: ExplainDeps & { limit?: number; paperIds?: readonly string[]; log?: (line: string) => void }): Promise<ExplainSummary> {
  const log = deps.log ?? (() => {});
  const { store } = deps;
  await store.migrate();
  const have = await store.listBreakdownIds();
  const judged = deps.paperIds ? (await store.listItems()).filter((i) => deps.paperIds!.includes(i.paper.id)) : await store.listItems({ categories: categoriesFor() });
  if (deps.paperIds) {
    const found = new Set(judged.map((i) => i.paper.id));
    for (const id of deps.paperIds) {
      if (!found.has(id)) log(`skipped ${id}: no judged paper has that id`);
      else if (have.has(id)) log(`skipped ${id}: it has a breakdown already`);
    }
  }
  const todo = bestFirst(judged.filter((i) => !have.has(i.paper.id))).slice(0, Math.max(0, deps.limit ?? BREAKDOWN_CONFIG.maxPapersPerRun));
  let explained = 0;
  let skipped = 0;
  let inARow = 0;
  let quotaReached = false;
  const quotes = { found: 0, of: 0 };
  try {
    for (const { paper } of todo) {
      try {
        const r = await explainPaper(deps, paper);
        if (r.status === "made") {
          explained++;
          inARow = 0;
          quotes.found += r.quotes.found;
          quotes.of += r.quotes.of;
          log(`${paper.id}: breakdown made, ${r.quotes.found} of ${r.quotes.of} quotes found on their pages (${r.pages} pages)`);
        } else if (r.status === "no-text") {
          skipped++;
          log(`skipped ${paper.id}: ${r.why}`);
        }
      } catch (e) {
        if (isQuotaError(e) || e instanceof ModelSetupError || ++inARow >= FAILURES_IN_A_ROW) throw e;
        skipped++;
        log(`skipped ${paper.id}: ${e instanceof Error ? e.message : "breakdown failed"}`);
      }
    }
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    quotaReached = true;
    log(`Model quota reached after ${explained} of ${todo.length} papers; the rest wait for the next run`);
  } finally {
    log(`gave ${explained} of ${todo.length} papers a breakdown${skipped ? `, skipped ${skipped}` : ""}`);
  }
  const left = await store.listBreakdownIds();
  const waiting = (await store.listItems({ categories: categoriesFor() })).filter((i) => !left.has(i.paper.id)).length;
  return { explained, skipped, waiting, quotaReached, quotes };
}

/** `npm run explain:papers` arguments: `--limit N` (or `--limit=N`) and any paper ids. Throws on anything else. */
export function parseExplainArgs(args: readonly string[]): { limit?: number; paperIds?: string[] } {
  let limit: number | undefined;
  const paperIds: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--limit" || a.startsWith("--limit=")) {
      const v = a === "--limit" ? args[++i] : a.slice("--limit=".length);
      limit = Number(v);
      if (!Number.isInteger(limit) || limit < 1) throw new Error(`--limit needs a whole number of papers, 1 or more, not "${v ?? ""}"`);
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option ${a}. Use --limit N and paper ids.`);
    } else {
      paperIds.push(a);
    }
  }
  return { ...(limit !== undefined && { limit }), ...(paperIds.length > 0 && { paperIds }) };
}
