import { isPersonal } from "@/config/mode";
import { openStoreFromEnv } from "@/store";
import type { StoredBreakdown } from "@/learn/types";
import type { Item } from "@/store/types";
import { PERSONAL_OWNER } from "../../feedback/owner";
import { isSameOrigin } from "../../paper/note/same-origin";
import { idFromSegments } from "../../paper/path";
import { isOwnSiteGet } from "../../pdf/stored-pdf";
import { breakdownMaker } from "../maker";

type Params = { params: Promise<{ paperId: string[] }> };

/** The judged paper and its stored breakdown, if it has one. `opened` also notes that the reader opened the paper. */
async function load(paperId: string, opened = false): Promise<{ item?: Item; stored?: StoredBreakdown }> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const [item] = await store.listItems({ paperId });
    if (!item) return {};
    // the review questions on Today come from papers opened in the reader (src/learn/review.ts)
    if (opened) await store.recordOpening(PERSONAL_OWNER, paperId);
    return { item, stored: await store.getBreakdown(paperId) };
  } finally {
    await store.close();
  }
}

/** How the breakdown stands, as JSON: the stored one, or what the maker says. */
function answer(paperId: string, stored: StoredBreakdown | undefined): Response {
  const body = stored ? { status: "ready", breakdown: stored.breakdown, pages: stored.pages, madeAt: stored.madeAt } : breakdownMaker.status(paperId);
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}

/**
 * Whether a paper's breakdown is ready (ADR 0014), as JSON: `{ status: "ready", breakdown, pages, madeAt }`, or
 * `{ status: "making" }`, `{ status: "failed", reason, why }` (the last try failed; opening the paper tries again), or
 * `{ status: "none" }`. Asking never starts one, so asking again and again spends no quota. Personal mode only; 404 for
 * a paper that isn't judged, 403 for another site's request.
 */
export async function GET(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return new Response(null, { status: 404 });
  if (!isOwnSiteGet(request.headers)) return new Response(null, { status: 403 });
  const paperId = idFromSegments((await params).paperId);
  const { item, stored } = await load(paperId);
  if (!item) return new Response(null, { status: 404 });
  return answer(paperId, stored);
}

/**
 * Note that the reader opened the paper, start its breakdown unless it has one or one is being made, and answer as GET
 * does. The reader sends this once it is open in the browser, so a link's prefetch of the reader neither counts as an
 * opening nor starts a breakdown. Same-origin only, so another site
 * can't spend the quota.
 */
export async function POST(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return new Response(null, { status: 404 });
  if (!isSameOrigin(request.headers)) return new Response(null, { status: 403 });
  const paperId = idFromSegments((await params).paperId);
  const { item, stored } = await load(paperId, true);
  if (!item) return new Response(null, { status: 404 });
  if (!stored) breakdownMaker.start(item.paper);
  return answer(paperId, stored);
}
