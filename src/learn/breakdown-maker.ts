import { isQuotaError, ModelSetupError } from "@/judge/model";
import type { Paper } from "@/sources/arxiv/types";
import { BreakdownRejected } from "./breakdown";
import type { Explained, NoTextReason } from "./explain";

/** Why the last try failed, for code: there was nothing to send (NoTextReason), or the model call failed. */
export type FailReason = NoTextReason | "quota" | "no-key" | "rejected" | "error";

/**
 * Where a paper's breakdown stands for the reader, apart from a stored one: being made now, the last try failed (`why`
 * is written for the reader, `reason` for code), or nothing has been tried since the site started.
 */
export type MakingStatus = { status: "making" } | { status: "failed"; reason: FailReason; why: string } | { status: "none" };

type Failure = { reason: FailReason; why: string };

type PaperRef = Pick<Paper, "id" | "title" | "pdfUrl">;

/** Why making a breakdown failed, in words for the reader. Nothing from the error itself, which may name a key or a path. */
function failure(e: unknown): Failure {
  if (isQuotaError(e)) return { reason: "quota", why: "Gemini's quota is used up for now. The morning update will make it." };
  if (e instanceof ModelSetupError) return { reason: "no-key", why: "There is no working model key, so Radar can't make breakdowns." };
  if (e instanceof BreakdownRejected) return { reason: "rejected", why: "The model's answers didn't hold together. Open the paper again to try once more." };
  return { reason: "error", why: "Making it failed. Open the paper again to try once more." };
}

/**
 * Makes breakdowns while the site runs, for the reader: opening a paper with none starts one at once, and the reader can
 * ask how it stands. One paper is made once at a time however often it is opened; a failure is kept until the next
 * open tries again. `explain` gives one paper its breakdown and keeps it (see explainPaper).
 */
export function createBreakdownMaker(deps: { explain: (paper: PaperRef) => Promise<Explained>; onError?: (paperId: string, error: unknown) => void }) {
  const making = new Map<string, Promise<void>>();
  const failed = new Map<string, Failure>();
  return {
    /** Start making the paper's breakdown unless it is being made. Never throws; how it went shows in `status`. */
    start(paper: PaperRef): void {
      if (making.has(paper.id)) return;
      failed.delete(paper.id);
      const run = (async () => {
        try {
          const r = await deps.explain(paper);
          if (r.status === "no-text") failed.set(paper.id, { reason: r.reason, why: r.why });
        } catch (e) {
          deps.onError?.(paper.id, e);
          failed.set(paper.id, failure(e));
        } finally {
          making.delete(paper.id);
        }
      })();
      making.set(paper.id, run);
    },
    status(paperId: string): MakingStatus {
      if (making.has(paperId)) return { status: "making" };
      const f = failed.get(paperId);
      return f === undefined ? { status: "none" } : { status: "failed", ...f };
    },
    /** Resolves when the paper's breakdown is no longer being made, for tests. */
    async settled(paperId: string): Promise<void> {
      await making.get(paperId);
    },
  };
}

export type BreakdownMaker = ReturnType<typeof createBreakdownMaker>;
