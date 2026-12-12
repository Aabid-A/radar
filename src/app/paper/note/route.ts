import { saveNote } from "@/app/feedback/actions";

/**
 * Keeps a note sent with navigator.sendBeacon while the page unloads (tab closed, browser back to another
 * site), when a server action call would be cut off. Same-origin only.
 */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return new Response(null, { status: 403 });
  const form = await request.formData();
  const { stored } = await saveNote(String(form.get("paper") ?? ""), String(form.get("note") ?? ""));
  return new Response(null, { status: stored ? 204 : 422 });
}
