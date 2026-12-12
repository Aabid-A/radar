import { describe, expect, it } from "vitest";
import { hasUnsavedWork, isEditing, REFRESH_GAP_MS, shouldRefresh, trackUnsaved } from "./refresh-on-focus";

const el = (tagName: string, attrs: Record<string, string> = {}, isContentEditable = false) =>
  ({ tagName, isContentEditable, getAttribute: (k: string) => attrs[k] ?? null }) as unknown as Element;

describe("refresh on focus", () => {
  it("refreshes when the tab comes back, at most once per gap", () => {
    const quiet = { editing: false, unsaved: false };
    expect(shouldRefresh({ now: 10_000, last: 0, ...quiet })).toBe(true);
    expect(shouldRefresh({ now: REFRESH_GAP_MS - 1, last: 0, ...quiet })).toBe(false);
  });

  it("waits while the reader is typing or a note isn't saved", () => {
    expect(shouldRefresh({ now: 10_000, last: 0, editing: true, unsaved: false })).toBe(false);
    expect(shouldRefresh({ now: 10_000, last: 0, editing: false, unsaved: true })).toBe(false);
  });

  it("counts text fields as typing, buttons and checkboxes not", () => {
    expect(isEditing(el("TEXTAREA"))).toBe(true);
    expect(isEditing(el("INPUT"))).toBe(true);
    expect(isEditing(el("INPUT", { type: "search" }))).toBe(true);
    expect(isEditing(el("INPUT", { type: "checkbox" }))).toBe(false);
    expect(isEditing(el("BUTTON"))).toBe(false);
    expect(isEditing(el("DIV", {}, true))).toBe(true);
    expect(isEditing(null)).toBe(false);
  });

  it("knows about unsaved work until it is stored or gone", () => {
    let unsaved = true;
    const stop = trackUnsaved(() => unsaved);
    expect(hasUnsavedWork()).toBe(true);
    unsaved = false;
    expect(hasUnsavedWork()).toBe(false);
    unsaved = true;
    stop();
    expect(hasUnsavedWork()).toBe(false);
  });
});
