import { ModelSetupError } from "@/judge/model";
import type { EnrichSummary } from "./enrich-papers";
import type { ImportSummary } from "./import-arxiv";
import type { JudgeSummary } from "./judge-papers";

export type UpdateSteps = {
  importPapers: () => Promise<ImportSummary>;
  judge: () => Promise<JudgeSummary>;
  enrich: () => Promise<EnrichSummary>;
};

export type UpdateResult = { ok: boolean; lines: string[] };

const message = (e: unknown) => (e instanceof Error ? e.message : "unknown error");

/** What to tell the reader when a step failed: a rejected key needs fixing, anything else can wait for the next run. */
export function failureLine(name: string, e: unknown): string {
  if (e instanceof ModelSetupError) return `${name}: failed. ${e.message}`;
  const m = message(e);
  if (/API_KEY_INVALID|API key not valid/.test(m)) return `${name}: failed. Gemini rejected the key: check GEMINI_API_KEY in .env.local.`;
  return `${name}: failed (${m.length > 160 ? `${m.slice(0, 160)}…` : m}). Run \`npm run update\` again later.`;
}

/**
 * One update of a laptop Radar: import new papers, then judge and enrich them. A step that
 * fails is reported and the rest still run (judging and enriching only need what's stored);
 * whatever wasn't done is picked up by the next update.
 */
export async function runUpdate(steps: UpdateSteps, log: (line: string) => void = () => {}): Promise<UpdateResult> {
  const lines: string[] = [];
  let ok = true;
  const step = async <T>(name: string, run: () => Promise<T>, say: (r: T) => string) => {
    log(`${name}...`);
    try {
      lines.push(`${name}: ${say(await run())}`);
    } catch (e) {
      ok = false;
      lines.push(failureLine(name, e));
    }
  };
  await step("Import", steps.importPapers, (r) => `${r.added} new papers (${r.fetched} fetched, ${r.skipped} already stored)`);
  await step("Judge", steps.judge, (r) =>
    [`${r.judged} papers judged`, r.skipped ? `${r.skipped} skipped` : "", r.waiting ? `${r.waiting} wait for the next update` : "", r.quotaReached ? "the model's quota is used up for now" : ""]
      .filter(Boolean)
      .join(", "),
  );
  await step("Enrich", steps.enrich, (r) => `${r.enriched} papers given citations and code${r.notFound ? `, ${r.notFound} not found yet` : ""}`);
  return { ok, lines };
}
