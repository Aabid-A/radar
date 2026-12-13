import { categoriesFor } from "@/config/industries";
import { isQuotaError, ModelSetupError } from "@/judge/model";
import { BREAKDOWN_CONFIG } from "@/learn/breakdown-config";
import { explainPaper, type ExplainDeps } from "@/learn/explain";
import { combinedScore, tieOrder } from "@/rank/rank";
import type { Item } from "@/store/types";
import { FAILURES_IN_A_ROW } from "./judge-papers";

/**
 * `waiting` counts judged papers in today's industries still without a breakdown after the run, leaving out those the
 * update has given up on (BREAKDOWN_CONFIG.maxFailures). `quotes` counts the steps and key terms of the breakdowns made, and how many of
 * them point at a passage found on its page. `stopped` says, in one plain line, why the pass ended early when it did
 * for anything but the quota (no model key, failures in a row).
 */
export type ExplainSummary = {
  explained: number;
  skipped: number;
  waiting: number;
  quotaReached: boolean;
  quotes: { found: number; of: number };
  stopped?: string;
};

/**
 * The Explain step's summary, the same in the morning update and `npm run explain:papers`: what was made, how many
 * quotes were found, what is left, and why it stopped early, if it did.
 */
export function explainSummaryLine(r: ExplainSummary): string {
  return [
    `${r.explained} papers given breakdowns`,
    r.quotes.of ? `${r.quotes.found} of ${r.quotes.of} quotes found on their pages (${Math.round((100 * r.quotes.found) / r.quotes.of)}%)` : "",
    r.skipped ? `${r.skipped} skipped` : "",
    r.waiting ? `${r.waiting} judged papers still without one` : "",
    r.quotaReached ? "the model's quota is used up for now" : "",
    r.stopped ? `stopped: ${r.stopped}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Best first: the order of the official ranking, on the default weights. */
const bestFirst = (items: Item[]) =>
  items
    .map((item) => ({ ...item, combined: combinedScore(item.judged) }))
    .sort((a, b) => b.combined - a.combined || tieOrder(a, b));

const message = (e: unknown) => (e instanceof Error ? e.message : "breakdown failed");

/**
 * Give judged papers their breakdowns (ADR 0014), best scores first, one at a time, keeping each as it goes. Papers
 * that have one are never sent again. Without `paperIds`, only papers in today's industries, leaving out papers whose
 * answers failed the check BREAKDOWN_CONFIG.maxFailures times (whoever asked); with them, just those papers, judged ones only,
 * whatever failed before. At most `limit` papers (config by default).
 *
 * Breakdowns are extra, so the pass never throws over the model: a spent quota ends it as a normal end, and a missing
 * key or model failures in a row end it with `stopped` saying why. A paper with no PDF or no text is skipped without a
 * call. One whose answers fail the check twice is skipped and counted against it.
 */
export async function explainPapers(deps: ExplainDeps & { limit?: number; paperIds?: readonly string[]; log?: (line: string) => void }): Promise<ExplainSummary> {
  const log = deps.log ?? (() => {});
  const { store } = deps;
  await store.migrate();
  const have = await store.listBreakdownIds();
  const failures = await store.listBreakdownFailures();
  const givenUpOn = (id: string) => (failures.get(id) ?? 0) >= BREAKDOWN_CONFIG.maxFailures;
  const judged = deps.paperIds
    ? (await store.listItems()).filter((i) => deps.paperIds!.includes(i.paper.id))
    : (await store.listItems({ categories: categoriesFor() })).filter((i) => !givenUpOn(i.paper.id));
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
  let stopped: string | undefined;
  const quotes = { found: 0, of: 0 };
  for (const { paper } of todo) {
    try {
      const r = await explainPaper(deps, paper);
      inARow = 0;
      if (r.status === "made") {
        explained++;
        quotes.found += r.quotes.found;
        quotes.of += r.quotes.of;
        log(`${paper.id}: breakdown made, ${r.quotes.found} of ${r.quotes.of} quotes found on their pages (${r.pages} pages)`);
      } else if (r.status === "no-text") {
        skipped++;
        log(`skipped ${paper.id}: ${r.why}`);
      }
    } catch (e) {
      if (isQuotaError(e)) {
        quotaReached = true;
        log(`Model quota reached after ${explained} of ${todo.length} papers; the rest wait for the next run`);
        break;
      }
      if (e instanceof ModelSetupError) {
        stopped = message(e).split("\n")[0];
        break;
      }
      skipped++;
      log(`skipped ${paper.id}: ${message(e)}`);
      if (++inARow >= FAILURES_IN_A_ROW) {
        stopped = `${inARow} papers failed in a row, the last: ${message(e)}`;
        break;
      }
    }
  }
  if (stopped) log(`Stopped: ${stopped}`);
  log(`gave ${explained} of ${todo.length} papers a breakdown${skipped ? `, skipped ${skipped}` : ""}`);
  const left = await store.listBreakdownIds();
  const after = await store.listBreakdownFailures();
  const waiting = (await store.listItems({ categories: categoriesFor() })).filter((i) => !left.has(i.paper.id) && (after.get(i.paper.id) ?? 0) < BREAKDOWN_CONFIG.maxFailures).length;
  return { explained, skipped, waiting, quotaReached, quotes, ...(stopped && { stopped }) };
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
