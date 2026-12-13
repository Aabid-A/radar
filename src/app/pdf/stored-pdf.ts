import { paperPdfs } from "@/pdf/paper-pdfs";
import type { Item } from "@/store/types";
import { isSameOrigin } from "../paper/note/same-origin";

/**
 * Whether a GET for a paper's PDF comes from Radar's own pages, or from an address typed in. Another site's request is
 * refused, so no other page can set off fetches from arXiv. A GET often carries no Origin, so the browser's
 * Sec-Fetch-Site is checked as well; an address typed in ("none") is let through.
 */
export const isOwnSiteGet = (headers: Headers): boolean => isSameOrigin(headers) && headers.get("sec-fetch-site") !== "cross-site";

/**
 * The paper's PDF from Radar's copy, fetched from arXiv on the first open (ADR 0012), or the status to answer instead:
 * 404 when arXiv has no PDF for it, 502 when arXiv couldn't be reached.
 */
export async function storedPdf(item: Item): Promise<{ pdf: Uint8Array } | { status: 404 | 502 }> {
  const result = await paperPdfs.get(item.paper);
  if (!result || "missing" in result) return { status: result?.missing === "unreachable" ? 502 : 404 };
  return { pdf: result.pdf };
}
