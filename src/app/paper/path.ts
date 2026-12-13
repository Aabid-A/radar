const withId = (base: string, paperId: string): string => `${base}/${paperId.split("/").map(encodeURIComponent).join("/")}`;

/** The address of a paper's own page. An old-style arXiv id keeps its slash: /paper/cs/0501001. */
export const paperPath = (paperId: string): string => withId("/paper", paperId);

/** Where Radar's reader shows a paper's PDF, in personal mode. */
export const readPath = (paperId: string): string => withId("/read", paperId);

/** The PDF file itself, served from Radar's own copy (arXiv's can't be read from another site). */
export const pdfPath = (paperId: string): string => withId("/pdf", paperId);

/** The paper's PDF with the reader's marks drawn in, as a download. */
export const exportPath = (paperId: string): string => withId("/export", paperId);

/** Where the reader loads and saves a paper's marks. */
export const marksPath = (paperId: string): string => withId("/marks", paperId);

/** Where the reader asks whether a paper's breakdown is ready (ADR 0014). */
export const breakdownPath = (paperId: string): string => withId("/breakdown", paperId);

/** The paper id from the page's catch-all segments, whether the slash came as "/" or "%2F". */
export function idFromSegments(segments: readonly string[]): string {
  return segments
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .join("/");
}
