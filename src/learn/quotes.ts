import { BREAKDOWN_CONFIG } from "./breakdown-config";

/**
 * A text reduced to what a quote must match: letters and digits only, lower case, with ligatures and other compatibility
 * forms spelled out ("ﬁ" is "fi"). `at` gives, for each character kept, where it was in the original text, so a match
 * can be read back in the page's own words. `chars` holds one entry per code point, so a letter outside the basic plane
 * (a math italic like "𝐷") keeps `chars` and `at` in step. Spaces, line breaks, hyphens and punctuation drop out, so a quote matches
 * across a line break or a word split by a hyphen at a line's end ("net-\nwork").
 */
function reduce(text: string): { chars: string[]; at: number[] } {
  const chars: string[] = [];
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    for (const c of ch.normalize("NFKC").toLowerCase()) {
      if (/[\p{L}\p{N}]/u.test(c)) {
        chars.push(c);
        at.push(i);
      }
    }
    i += ch.length;
  }
  return { chars, at };
}

/** Where `want` first starts in `chars`, entry by entry, or -1. */
function indexOf(chars: readonly string[], want: readonly string[]): number {
  outer: for (let i = 0; i + want.length <= chars.length; i++) {
    for (let j = 0; j < want.length; j++) if (chars[i + j] !== want[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * Where `quote` stands in `text`, as offsets into it (`to` past its last character and any closing punctuation), or
 * undefined when the text doesn't hold it. Matched as findQuote matches; the reader uses it on PDF.js's text layer.
 */
export function quoteSpan(text: string, quote: string): { from: number; to: number } | undefined {
  const want = reduce(quote).chars;
  if (want.length < BREAKDOWN_CONFIG.minQuoteChars) return undefined;
  const page = reduce(text);
  const start = indexOf(page.chars, want);
  if (start < 0) return undefined;
  const from = page.at[start]!;
  const lastChar = page.at[start + want.length - 1]!;
  // through the whole last character (one that NFKC split, like "ﬁ", counts once), and any closing punctuation
  const to = lastChar + [...text.slice(lastChar)][0]!.length;
  const tail = /^[.!?)\]"'”’]*/.exec(text.slice(to))![0];
  return { from, to: to + tail.length };
}

/**
 * Where `quote` stands on a page, in the page's own words (spaces and line breaks made single spaces), or undefined when
 * the page doesn't hold it. Too short a quote (under BREAKDOWN_CONFIG.minQuoteChars letters and digits) never counts:
 * it could match almost anywhere, so it can't point at a passage.
 */
export function findQuote(pageText: string, quote: string): string | undefined {
  const span = quoteSpan(pageText, quote);
  return span && pageText.slice(span.from, span.to).replace(/\s+/g, " ").trim();
}
