import { isPersonal } from "@/config/mode";
import { paperPdfs } from "@/pdf/paper-pdfs";
import { openStoreFromEnv } from "@/store";
import type { Item } from "@/store/types";
import { idFromSegments } from "../../paper/path";

type Params = { params: Promise<{ paperId: string[] }> };

/**
 * A paper's PDF from Radar's own copy, fetched from arXiv on the first open (ADR 0012). Served from this origin
 * because arXiv's PDFs can't be read by a page on another site. Personal mode only.
 *
 * 404: no such paper, or arXiv has no PDF for it. 502: arXiv couldn't be reached; the reader offers the link.
 */
export async function GET(_request: Request, { params }: Params): Promise<Response> {
  if (!isPersonal()) return new Response(null, { status: 404 });
  const paperId = idFromSegments((await params).paperId);
  const store = openStoreFromEnv();
  let item: Item | undefined;
  try {
    await store.migrate();
    [item] = await store.listItems({ paperId });
  } finally {
    await store.close();
  }
  if (!item) return new Response(null, { status: 404 });
  const result = await paperPdfs.get(item.paper);
  if (!result || "missing" in result) return new Response(null, { status: result?.missing === "unreachable" ? 502 : 404 });
  return new Response(result.pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(result.pdf.byteLength),
      // the copy never changes: it is the version the paper was imported at
      "cache-control": "private, max-age=604800",
    },
  });
}
