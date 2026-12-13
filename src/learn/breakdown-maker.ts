import { isQuotaError, ModelSetupError } from "@/judge/model";
import type { Paper } from "@/sources/arxiv/types";
import { BreakdownRejected } from "./breakdown";
import type { Explained } from "./explain";

/**
 * Where a paper's breakdown stands for the reader, apart from a stored one: being made now, the last try failed (`why`
 * is written for the reader), or nothing has been tried since the site started.
 */
export type MakingStatus = { status: "making" } | { status: "failed"; why: string } | { status: "none" };

type PaperRef = Pick<Paper, "id" | "title" | "pdfUrl">;

/** Why making a breakdown failed, in words for the reader. Nothing from the error itself, which may name a key or a path. */
function failureWhy(e: unknown): string {
  if (isQuotaError(e)) return "Gemini's quota is used up for now. The morning update will make it.";
  if (e instanceof ModelSetupError) return "There is no working model key, so Radar can't make breakdowns.";
  if (e instanceof BreakdownRejected) return "The model's answers didn't hold together. Open the paper again to try once more.";
  return "Making it failed. Open the paper again to try once more.";
}

/**
 * Makes breakdowns while the site runs, for the reader: opening a paper with none starts one at once, and the reader can
 * ask how it stands. One paper is made once at a time however often it is opened; a failure is kept until the next
 * open tries again. `explain` gives one paper its breakdown and keeps it (see explainPaper).
 */
export function createBreakdownMaker(deps: { explain: (paper: PaperRef) => Promise<Explained>; onError?: (paperId: string, error: unknown) => void }) {
  const making = new Map<string, Promise<void>>();
  const failed = new Map<string, string>();
  return {
    /** Start making the paper's breakdown unless it is being made. Never throws; how it went shows in `status`. */
    start(paper: PaperRef): void {
      if (making.has(paper.id)) return;
      failed.delete(paper.id);
      const run = (async () => {
        try {
          const r = await deps.explain(paper);
          if (r.status === "no-text") failed.set(paper.id, r.why);
        } catch (e) {
          deps.onError?.(paper.id, e);
          failed.set(paper.id, failureWhy(e));
        } finally {
          making.delete(paper.id);
        }
      })();
      making.set(paper.id, run);
    },
    status(paperId: string): MakingStatus {
      if (making.has(paperId)) return { status: "making" };
      const why = failed.get(paperId);
      return why === undefined ? { status: "none" } : { status: "failed", why };
    },
    /** Resolves when the paper's breakdown is no longer being made, for tests. */
    async settled(paperId: string): Promise<void> {
      await making.get(paperId);
    },
  };
}

export type BreakdownMaker = ReturnType<typeof createBreakdownMaker>;
