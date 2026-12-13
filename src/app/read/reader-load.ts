/**
 * Why the reader has no PDF to show:
 * - "offline": this device is offline;
 * - "radar-unreachable": the request never reached Radar (the laptop asleep, or on another network);
 * - "radar-error": Radar answered with an error of its own;
 * - "arxiv-unreachable": Radar has no copy yet and couldn't reach arXiv for one (502);
 * - "not-at-source": arXiv has no PDF for the paper (404);
 * - "unreadable": Radar refused the request (403), or the file isn't a PDF the reader can show.
 */
export type LoadFailure = "offline" | "radar-unreachable" | "radar-error" | "arxiv-unreachable" | "not-at-source" | "unreadable";

/**
 * What a failed request for the PDF (src/app/pdf) means. `answer` is undefined when the request got no answer at all;
 * `online` is the browser's navigator.onLine.
 */
export function loadFailure(answer: { status: number } | undefined, online: boolean): LoadFailure {
  if (!answer) return online ? "radar-unreachable" : "offline";
  if (answer.status === 502) return "arxiv-unreachable";
  if (answer.status === 404) return "not-at-source";
  // Radar refused the request (another site's, or a proxy in the way); arXiv wasn't the problem
  if (answer.status === 403) return "unreadable";
  return "radar-error";
}

/**
 * What the reader says about each failure, and whether trying again could help. A link to the original on arXiv
 * shows beside each (ReaderProblem), so the words point to it there and never to the toolbar, which shows arXiv only
 * as an icon at the iPad's width.
 */
export const LOAD_PROBLEMS: Record<LoadFailure, { message: string; retry: boolean }> = {
  offline: { message: "This device is offline, so Radar can't be reached. Connect to the network, then try again.", retry: true },
  "radar-unreachable": {
    message: "Radar couldn't be reached. Check that the laptop running it is awake and on the same network, then try again.",
    retry: true,
  },
  "radar-error": { message: "Radar ran into a problem opening this PDF. Try again, or open the original on arXiv.", retry: true },
  "arxiv-unreachable": {
    message: "arXiv couldn't be reached, so Radar has no copy of this PDF yet. Try again in a moment, or open the original on arXiv.",
    retry: true,
  },
  "not-at-source": { message: "arXiv has no PDF for this paper. Its page on arXiv may link another version.", retry: false },
  unreadable: { message: "This PDF couldn't be shown here. The original opens on arXiv.", retry: false },
};

/** What the reader says while the PDF loads: only the first open, with no copy on the laptop yet, waits for arXiv. */
export const loadingText = (stored: boolean): string =>
  stored ? "Opening the PDF." : "Getting the PDF from arXiv. Radar keeps a copy, so this wait happens only the first time.";
