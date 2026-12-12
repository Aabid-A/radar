import { saveNote } from "@/app/feedback/actions";
import { isSameOrigin } from "./same-origin";

/** What navigator.sendBeacon sends a FormData as, plus the plain form encoding. */
const FORM_TYPES = ["multipart/form-data", "application/x-www-form-urlencoded"];

/**
 * Keeps a note sent with navigator.sendBeacon while the page unloads (tab closed, browser back to another
 * site), when a server action call would be cut off. Same-origin only.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request.headers)) return new Response(null, { status: 403 });
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!FORM_TYPES.includes(type)) return new Response(null, { status: 415 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response(null, { status: 400 });
  }
  const { stored } = await saveNote(String(form.get("paper") ?? ""), String(form.get("note") ?? ""));
  return new Response(null, { status: stored ? 204 : 422 });
}
