/** The address of a paper's own page. An old-style arXiv id keeps its slash: /paper/cs/0501001. */
export const paperPath = (paperId: string): string => `/paper/${paperId.split("/").map(encodeURIComponent).join("/")}`;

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
