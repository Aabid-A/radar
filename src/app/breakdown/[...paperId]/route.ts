import { isPersonal } from "@/config/mode";
import { openStoreFromEnv } from "@/store";
import type { StoredBreakdown } from "@/learn/types";
import { idFromSegments } from "../../paper/path";
import { isOwnSiteGet } from "../../pdf/stored-pdf";
import { breakdownMaker } from "../maker";

type Params = { params: Promise<{ paperId: string[] }> };

/**
 * Whether a paper's breakdown is ready (ADR 0014), as JSON: `{ status: "ready", breakdown, pages, madeAt }`, or
 * `{ status: "making" }`, `{ status: "failed", why }` (the last try failed; opening the paper tries again), or
 * `{ status: "none" }`. Opening the paper in the reader starts one; asking here never does, so asking again and again
 * spends no quota. Personal mode only; 404 for a paper that isn't judged, 403 for another site's request.
 */
export async function GET(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return new Response(null, { status: 404 });
  if (!isOwnSiteGet(request.headers)) return new Response(null, { status: 403 });
  const paperId = idFromSegments((await params).paperId);
  const store = openStoreFromEnv();
  let judged = false;
  let stored: StoredBreakdown | undefined;
  try {
    await store.migrate();
    judged = (await store.listItems({ paperId })).length > 0;
    if (judged) stored = await store.getBreakdown(paperId);
  } finally {
    await store.close();
  }
  if (!judged) return new Response(null, { status: 404 });
  const body = stored ? { status: "ready", breakdown: stored.breakdown, pages: stored.pages, madeAt: stored.madeAt } : breakdownMaker.status(paperId);
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
