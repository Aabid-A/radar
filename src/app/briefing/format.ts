/** First author, plus "et al." when there are more than two; both names when there are two. */
export function authorLine(authors: string[]): string {
  if (authors.length > 2) return `${authors[0]} et al.`;
  return authors.join(", ");
}
