import { ModelSetupError } from "@/judge/model";
import type { RunOutcome } from "@/local/update-runs";
import type { EmbedSummary } from "./embed-papers";
import type { EnrichSummary } from "./enrich-papers";
import type { ExplainSummary } from "./explain-papers";
import type { ImportSummary } from "./import-arxiv";
import type { JudgeSummary, RejudgeSummary } from "./judge-papers";

export type UpdateSteps = {
  importPapers: () => Promise<ImportSummary>;
  judge: () => Promise<JudgeSummary>;
  /** Judge stored papers again on the judge's scale (ADR 0013). Papers left on the old scale don't make the run partial. */
  rejudge: () => Promise<RejudgeSummary>;
  /** Give judged papers their meaning vectors. Papers left without one don't make the run partial. */
  embed: () => Promise<EmbedSummary>;
  enrich: () => Promise<EnrichSummary>;
  /**
   * Give judged papers their breakdowns (ADR 0014) with the model quota judging left. Runs last, so it never delays
   * the other steps. Papers left without one don't make the run partial.
   */
  explain: () => Promise<ExplainSummary>;
  /** Papers still unjudged, for a run whose judge step failed and so gave no summary. */
  countWaiting: () => Promise<number>;
};

/** The first step that failed, and why in one short line. */
export type UpdateFailure = { step: string; reason: string };

/**
 * `ok` is false when a step failed, and `failed` names the first one; `waiting` counts papers left
 * for the next update (beyond the run's cap, after the quota ran out, or skipped).
 */
export type UpdateResult = { ok: boolean; lines: string[]; waiting: number; failed?: UpdateFailure };

/** A run that failed before or outside the update steps (no key, the database didn't open). */
export const failedResult = (step: string, e: unknown): UpdateResult => ({
  ok: false,
  lines: [failureLine(step, e)],
  waiting: 0,
  failed: { step, reason: failureReason(e) },
});

/** A run stopped by Ctrl+C or a stop signal. */
export const INTERRUPTED: UpdateResult = {
  ok: false,
  lines: ["Update: interrupted. Run `npm run update` again to pick up the rest."],
  waiting: 0,
  failed: { step: "Update", reason: "interrupted" },
};

const message = (e: unknown) => (e instanceof Error ? e.message : "unknown error");

const REASON_MAX = 120;

/** Why a step failed, in one line of at most REASON_MAX characters, for the status line. */
export function failureReason(e: unknown): string {
  const m = message(e);
  if (!(e instanceof ModelSetupError) && /API_KEY_INVALID|API key not valid/.test(m)) return "Gemini rejected the key: check GEMINI_API_KEY in .env.local";
  const line = (m.split("\n")[0] ?? "").trim() || "unknown error";
  return line.length > REASON_MAX ? `${line.slice(0, REASON_MAX - 1)}…` : line;
}

/** What to tell the reader when a step failed: a rejected key needs fixing, anything else can wait for the next run. */
export function failureLine(name: string, e: unknown): string {
  if (e instanceof ModelSetupError) return `${name}: failed. ${e.message}`;
  const m = message(e);
  if (/API_KEY_INVALID|API key not valid/.test(m)) return `${name}: failed. Gemini rejected the key: check GEMINI_API_KEY in .env.local.`;
  return `${name}: failed (${m.length > 160 ? `${m.slice(0, 160)}…` : m}). Run \`npm run update\` again later.`;
}

/**
 * One update of a laptop Radar: import new papers, then judge them, judge stored papers again on the judge's
 * scale (ADR 0013), embed and enrich them, and give judged papers breakdowns (ADR 0014). A step that
 * fails is reported and the rest still run (judging and enriching only need what's stored);
 * whatever wasn't done is picked up by the next update.
 */
export async function runUpdate(steps: UpdateSteps, log: (line: string) => void = () => {}): Promise<UpdateResult> {
  const lines: string[] = [];
  let ok = true;
  let waiting: number | undefined;
  let failed: UpdateFailure | undefined;
  /**
   * `say` gives the step's line, or nothing for a step with nothing to report. An `extra` step's failure is said in its
   * line but never fails the run: what it does can wait for the next update.
   */
  const step = async <T>(name: string, run: () => Promise<T>, say: (r: T) => string | undefined, extra = false) => {
    log(`${name}...`);
    try {
      const line = say(await run());
      if (line !== undefined) lines.push(`${name}: ${line}`);
    } catch (e) {
      if (extra) {
        lines.push(`${name}: stopped (${failureReason(e)}); the rest wait for the next update`);
        return;
      }
      ok = false;
      failed ??= { step: name, reason: failureReason(e) };
      lines.push(failureLine(name, e));
    }
  };
  await step("Import", steps.importPapers, (r) => `${r.added} new papers (${r.fetched} fetched, ${r.skipped} already stored)`);
  let judged = false;
  let judgeQuotaReached = false;
  await step("Judge", steps.judge, (r) => {
    judged = true;
    waiting = r.waiting;
    judgeQuotaReached = r.quotaReached;
    return [`${r.judged} papers judged`, r.skipped ? `${r.skipped} skipped` : "", r.waiting ? `${r.waiting} wait for the next update` : "", r.quotaReached ? "the model's quota is used up for now" : ""]
      .filter(Boolean)
      .join(", ");
  });
  // If even the count fails, the judge step's failure already says what went wrong.
  waiting ??= await steps.countWaiting().catch(() => 0);
  // New papers come first: with the quota spent on them, judging old ones again waits for the next update, which
  // the run doesn't count as partial or failed. It waits too when judging failed, since the same model would fail
  // again and the judge step already says why. Once every paper is on the 1-10 scale the step says nothing.
  let modelFree = judged && !judgeQuotaReached;
  if (modelFree) {
    modelFree = false;
    await step("Rejudge", steps.rejudge, (r) => {
      modelFree = !r.quotaReached;
      return r.rejudged === 0 && r.waiting === 0
        ? undefined
        : [`${r.rejudged} papers judged again on the 1-10 scale`, r.skipped ? `${r.skipped} skipped` : "", r.waiting ? `${r.waiting} wait for the next update` : "", r.quotaReached ? "the model's quota is used up for now" : ""]
            .filter(Boolean)
            .join(", ");
    });
  }
  await step("Embed", steps.embed, (r) =>
    r.skipped
      ? `skipped (${r.skipped})`
      : [`${r.embedded} papers given meaning vectors`, r.failed ? `${r.failed} failed` : "", r.waiting ? `${r.waiting} wait for the next update` : "", r.quotaReached ? "the embedding quota is used up for now" : ""]
          .filter(Boolean)
          .join(", "),
  );
  await step("Enrich", steps.enrich, (r) => `${r.enriched} papers given citations and code${r.notFound ? `, ${r.notFound} not found yet` : ""}`);
  // Breakdowns only get the quota judging and judging again leave: none when either ran out of it, or failed (the same
  // model would fail again, and that step already says why). Last, so they never hold up the steps above. Breakdowns
  // are extra: however the step ends, the run's outcome is the other steps'.
  if (modelFree)
    await step(
      "Explain",
      steps.explain,
      (r) =>
        r.explained === 0 && r.skipped === 0 && !r.quotaReached && !r.stopped
          ? undefined
          : [
              `${r.explained} papers given breakdowns`,
              r.quotes.of ? `${r.quotes.found} of ${r.quotes.of} quotes found` : "",
              r.skipped ? `${r.skipped} skipped` : "",
              r.waiting ? `${r.waiting} wait` : "",
              r.quotaReached ? "the model's quota is used up for now" : "",
              r.stopped ? `stopped: ${r.stopped}` : "",
            ]
              .filter(Boolean)
              .join(", "),
      true,
    );
  return failed ? { ok, lines, waiting, failed } : { ok, lines, waiting };
}

/** How an update run ended: failed when a step failed, partial when every step worked but papers wait, else ok. */
export function updateOutcome(r: UpdateResult): RunOutcome {
  if (!r.ok) return "failed";
  return r.waiting > 0 ? "partial" : "ok";
}
