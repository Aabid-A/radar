import { modelAdapter } from "@/judge/model";
import { assertModelKey, loadLocalEnv } from "@/local/env";
import { takeUpdateLock } from "@/local/update-lock";
import { paperPdfs } from "@/pdf/paper-pdfs";
import { openStoreFromEnv } from "@/store";
import { explainPapers, parseExplainArgs, type ExplainSummary } from "./explain-papers";
import { failureReason } from "./update";

// `npm run explain:papers -- [--limit N] [paper ids]`: give judged papers their breakdowns (ADR 0014), best scores first,
// up to the per-run cap or N; with ids, just those papers. One model call per paper (two if an answer fails the check),
// plus a PDF fetched from arXiv for papers with no copy yet. Reads .env.local like `npm run update` and takes the same
// lock. RADAR_MODEL_PROVIDER picks the model; its key is read by the adapter, never logged. Ends with one summary line,
// never a stack trace.

/** The run's last line: what was made, how many quotes were found, and why it stopped early, if it did. */
function summaryLine(r: ExplainSummary): string {
  return (
    [
      `${r.explained} papers given breakdowns`,
      r.quotes.of ? `${r.quotes.found} of ${r.quotes.of} quotes found on their pages (${Math.round((100 * r.quotes.found) / r.quotes.of)}%)` : "",
      r.skipped ? `${r.skipped} skipped` : "",
      `${r.waiting} judged papers still without one`,
      r.quotaReached ? "the model's quota is used up for now" : "",
      r.stopped ? `stopped: ${r.stopped}` : "",
    ]
      .filter(Boolean)
      .join(", ") + "."
  );
}

async function main(): Promise<void> {
  loadLocalEnv();
  let args: ReturnType<typeof parseExplainArgs>;
  try {
    args = parseExplainArgs(process.argv.slice(2));
    assertModelKey();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
    return;
  }
  const lock = takeUpdateLock();
  if (!lock.taken) {
    console.log("An update is running; it makes breakdowns too. Try again when it has finished.");
    return;
  }
  const store = openStoreFromEnv();
  try {
    const r = await explainPapers({ model: modelAdapter(), store, pdfs: paperPdfs, ...args, log: console.log });
    console.log(summaryLine(r));
  } catch (e) {
    console.error(`Stopped: ${failureReason(e)}`);
    process.exitCode = 1;
  } finally {
    await store.close();
    lock.release();
  }
}

await main();
