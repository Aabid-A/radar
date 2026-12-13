import { isPersonal } from "@/config/mode";
import { parseMarksChange } from "@/pdf/marks";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "../../feedback/owner";
import { isSameOrigin } from "../../paper/note/same-origin";
import { idFromSegments } from "../../paper/path";

type Params = { params: Promise<{ paperId: string[] }> };

/** The largest change body taken, far above a save's worth of strokes. */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const notFound = () => new Response(null, { status: 404 });

/**
 * Saves a change to the marks (`{ add, remove }` as JSON, see src/pdf/marks.ts). Same-origin only, and JSON only, so
 * another site can't send one without a preflight it would fail. Personal mode only.
 */
export async function POST(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return notFound();
  if (!isSameOrigin(request.headers)) return new Response(null, { status: 403 });
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return new Response(null, { status: 415 });
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  let change;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
    change = parseMarksChange(JSON.parse(text));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!change) return new Response(null, { status: 422 });
  const paperId = idFromSegments((await params).paperId);
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    if (!(await store.hasPaper(paperId))) return notFound();
    await store.saveMarks(PERSONAL_OWNER, paperId, change);
  } finally {
    await store.close();
  }
  return new Response(null, { status: 204 });
}
