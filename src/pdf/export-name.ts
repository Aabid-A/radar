/** The exported file's name: the paper's title made safe for a file name, then "(marked up)" (#146). */

/** The most a title may take in the name, in UTF-8 bytes: room for the suffix within the 255-byte limit of most file systems. */
const TITLE_BYTES = 200;

const utf8Length = (s: string) => new TextEncoder().encode(s).length;

/**
 * "<title> (marked up).pdf". Characters that some system refuses in a file name (`/ \ : * ? " < > |` and control
 * characters) become spaces, a per cent sign becomes " percent" (some apps read "%" as the start of an escape), runs of space become one, and a long title is cut at a word where it can be. A title
 * left empty falls back to `fallback` (the paper's id, its slash made safe).
 */
export function exportFileName(title: string, fallback: string): string {
  const clean = (s: string) =>
    s
      .normalize("NFC")
      .replace(/\s*%/g, " percent")
      .replace(/[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s.]+|[\s.]+$/g, "");
  let name = clean(title);
  if (utf8Length(name) > TITLE_BYTES) {
    let cut = "";
    for (const char of name) {
      if (utf8Length(cut + char) > TITLE_BYTES) break;
      cut += char;
    }
    const atWord = cut.lastIndexOf(" ");
    name = clean(atWord > cut.length / 2 ? cut.slice(0, atWord) : cut);
  }
  return `${name || clean(fallback) || "Paper"} (marked up).pdf`;
}

/**
 * The Content-Disposition header that downloads a file under `name`: an ASCII name for old clients (accents dropped,
 * anything else as "_") and the full name as UTF-8 (RFC 6266), which Safari, Chrome and Firefox use.
 */
export function attachmentHeader(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/[%"\\]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
