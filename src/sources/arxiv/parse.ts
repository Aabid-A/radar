import type { Paper } from "./types";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return ENTITIES[e] ?? m;
    });
}

const clean = (s: string) => decode(s).replace(/\s+/g, " ").trim();

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return m?.[1] === undefined ? null : clean(m[1]);
}

function attr(el: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(el);
  return m?.[1] === undefined ? null : decode(m[1]);
}

/** Strip the host and version: http://arxiv.org/abs/2412.01234v2 -> 2412.01234 */
export function arxivIdFromUrl(url: string): string {
  return url.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
}

/** Parse an arXiv Atom feed into papers. Entries missing an id or title are skipped. */
export function parseAtomFeed(xml: string): Paper[] {
  const papers: Paper[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const entry = m[1] ?? "";
    const idUrl = tag(entry, "id");
    const title = tag(entry, "title");
    if (!idUrl || !title) continue;
    const id = arxivIdFromUrl(idUrl);
    const links = [...entry.matchAll(/<link\s[^>]*\/?>/g)].map((l) => l[0]);
    const pdf = links.find((l) => attr(l, "title") === "pdf" || attr(l, "type") === "application/pdf");
    const categories = [...entry.matchAll(/<category\s[^>]*\/?>/g)]
      .map((c) => attr(c[0], "term"))
      .filter((t): t is string => !!t);
    papers.push({
      id,
      title,
      authors: [...entry.matchAll(/<author>([\s\S]*?)<\/author>/g)]
        .map((a) => tag(a[1] ?? "", "name"))
        .filter((n): n is string => !!n),
      abstract: tag(entry, "summary") ?? "",
      categories,
      publishedAt: tag(entry, "published") ?? "",
      updatedAt: tag(entry, "updated") ?? "",
      absUrl: `https://arxiv.org/abs/${id}`,
      pdfUrl: (pdf && attr(pdf, "href")) || null,
    });
  }
  return papers;
}

/** Where a paper's PDF opens: the link arXiv gave (over https), else arXiv's PDF address for its id. */
export function pdfLink(paper: Pick<Paper, "id" | "pdfUrl">): string {
  return paper.pdfUrl?.replace(/^http:\/\//, "https://") ?? `https://arxiv.org/pdf/${paper.id}`;
}
