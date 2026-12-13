import { isPersonal } from "@/config/mode";
import { exportFileName, attachmentHeader } from "@/pdf/export-name";
import { exportMarkedPdf } from "@/pdf/export-pdf";
import type { Mark } from "@/pdf/marks";
import { openStoreFromEnv } from "@/store";
import type { Item } from "@/store/types";
import { PERSONAL_OWNER } from "../../feedback/owner";
import { idFromSegments } from "../../paper/path";
import { isOwnSiteGet, storedPdf } from "../../pdf/stored-pdf";

type Params = { params: Promise<{ paperId: string[] }> };

/**
 * A paper's marked-up copy: its PDF with every mark drawn in, as a download named after it (issue 146). Made on
 * the laptop from Radar's copy and the saved marks each time it is asked for; neither is changed, and nothing is
 * kept. Personal mode only.
 *
 * 404: no such paper, or arXiv has no PDF for it. 502: arXiv couldn't be reached. 403: another site's request.
 * 500: the PDF couldn't be read to write the marks into.
 */
export async function GET(request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return new Response(null, { status: 404 });
  if (!isOwnSiteGet(request.headers)) return new Response(null, { status: 403 });
  const paperId = idFromSegments((await params).paperId);
  const store = openStoreFromEnv();
  let item: Item | undefined;
  let marks: Mark[] = [];
  try {
    await store.migrate();
    [item] = await store.listItems({ paperId });
    if (item) marks = await store.listMarks(PERSONAL_OWNER, paperId);
  } finally {
    await store.close();
  }
  if (!item) return new Response(null, { status: 404 });
  const result = await storedPdf(item);
  if ("status" in result) return new Response(null, { status: result.status });
  let pdf: Uint8Array;
  try {
    pdf = await exportMarkedPdf(result.pdf, marks);
  } catch (e) {
    console.warn(`Couldn't export the PDF of ${paperId}: ${e instanceof Error ? e.message : String(e)}`);
    return new Response(null, { status: 500 });
  }
  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(pdf.byteLength),
      "content-disposition": attachmentHeader(exportFileName(item.paper.title, paperId)),
      // made from the marks as they are now: never a stale copy
      "cache-control": "no-store",
    },
  });
}
