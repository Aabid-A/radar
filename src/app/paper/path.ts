/** The address of a paper's own page. */
export const paperPath = (paperId: string): string => `/paper/${encodeURIComponent(paperId)}`;
