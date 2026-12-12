/** The least time between two refreshes, so flicking between apps or tabs doesn't hammer the server. */
export const REFRESH_GAP_MS = 2000;

const TEXT_INPUTS = new Set(["", "text", "search", "email", "url", "tel", "number", "password"]);

/** Whether the reader is typing into this element, which a refresh must not disturb. */
export function isEditing(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") return TEXT_INPUTS.has((el.getAttribute("type") ?? "").toLowerCase());
  return (el as HTMLElement).isContentEditable === true;
}

/** A tab shown again refreshes its data, unless it just did, or the reader is typing or has unsaved work. */
export function shouldRefresh({ now, last, editing, unsaved }: { now: number; last: number; editing: boolean; unsaved: boolean }): boolean {
  return !editing && !unsaved && now - last >= REFRESH_GAP_MS;
}

const unsavedChecks = new Set<() => boolean>();

/** Report unsaved work (a note still being typed or saved) while `check` returns true. Returns the undo. */
export function trackUnsaved(check: () => boolean): () => void {
  unsavedChecks.add(check);
  return () => void unsavedChecks.delete(check);
}

export const hasUnsavedWork = (): boolean => [...unsavedChecks].some((check) => check());
