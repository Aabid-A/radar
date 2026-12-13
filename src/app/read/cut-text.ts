/**
 * Text cut to at most `max` UTF-16 units, ending in an ellipsis when cut. Never cut between the two halves of a
 * character that takes two units (an emoji, a rarer CJK character), which would leave half of one.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = max - 1;
  if (/[\uD800-\uDBFF]/.test(text[cut - 1] ?? "")) cut--;
  return `${text.slice(0, cut).trimEnd()}…`;
}

/**
 * Text kept to at most `max` UTF-16 units, the way the server counts (MARK_LIMITS), with no ellipsis: what a text box
 * takes. Never ends on half of a character that takes two units.
 */
export function fitText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = /[\uD800-\uDBFF]/.test(text[max - 1] ?? "") ? max - 1 : max;
  return text.slice(0, cut);
}
