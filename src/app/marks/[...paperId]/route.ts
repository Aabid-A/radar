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
 * A save from Radar's own page refused: logged on the laptop, so a change refused as the tab closed (whose answer the
 * page never hears) isn't lost without a word. Says the paper and why, never the marks themselves.
 */
function refuse(status: 400 | 413 | 415 | 422, paperId: string, why: string): Response {
  console.warn(`Refused a save of marks on ${paperId} (${status}): ${why}`);
  return new Response(null, { status });
}

/**
 * Saves a change to the marks (`{ add, remove }` as JSON, see src/pdf/marks.ts). Same-origin only, and JSON only, so
 * another site can't send one without a preflight it would fail. Personal mode only.
 */
export async function POST(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return notFound();
  if (!isSameOrigin(request.headers)) return new Response(null, { status: 403 });
  const paperId = idFromSegments((await params).paperId);
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return refuse(415, paperId, "not JSON");
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return refuse(413, paperId, "too big");
  let change;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return refuse(413, paperId, "too big");
    change = parseMarksChange(JSON.parse(text));
  } catch {
    return refuse(400, paperId, "unreadable JSON");
  }
  if (!change) return refuse(422, paperId, "not a valid change of marks");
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
