/** Input types that take typed text, where Cmd-Z undoes the typing. A checkbox or a button doesn't. */
const TYPED_INPUTS = new Set(["text", "search", "url", "email", "tel", "password", "number", ""]);

type Target = { closest?: (selector: string) => { getAttribute?: (name: string) => string | null; tagName?: string } | null } | null;

/**
 * Whether a key goes to a field the reader types in: a text box, a note's editor, the header's search box, or
 * anything editable. There, Cmd-Z or Ctrl-Z undoes the typing, as in any text box, and never the last mark.
 */
export function isTypingIn(target: Target): boolean {
  const field = target?.closest?.('textarea, input, select, [contenteditable]:not([contenteditable="false"])');
  if (!field) return false;
  if (field.tagName?.toLowerCase() !== "input") return true;
  return TYPED_INPUTS.has((field.getAttribute?.("type") ?? "").toLowerCase());
}

/** The keyboard's Cmd-Z or Ctrl-Z, without Shift (redo) or Alt. */
export const isUndoKey = (e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean =>
  (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z";

/**
 * The radio an arrow key moves to in a group of `count`, as in any radio group: right and down to the next, left and
 * up to the one before, round from the end to the start; Home and End to the first and the last. Undefined for any
 * other key.
 */
export function nextRadio(key: string, index: number, count: number): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}
