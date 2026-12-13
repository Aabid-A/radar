import { describe, expect, it } from "vitest";
import { isTypingIn, isUndoKey, nextRadio } from "./keys";

/** A stand-in for an element: `closest` finds the field itself when it matches the selector's kind. */
const el = (tag: string, attrs: Record<string, string> = {}) => {
  const field = { tagName: tag.toUpperCase(), getAttribute: (name: string) => attrs[name] ?? null };
  const editable = "contenteditable" in attrs && attrs.contenteditable !== "false";
  const matches = ["textarea", "input", "select"].includes(tag) || editable;
  return { closest: () => (matches ? field : null) };
};

describe("isTypingIn", () => {
  it("is true in the header's search box, a note's text and other text boxes", () => {
    expect(isTypingIn(el("input", { type: "search" }))).toBe(true);
    expect(isTypingIn(el("textarea"))).toBe(true);
    expect(isTypingIn(el("input"))).toBe(true);
    expect(isTypingIn(el("div", { contenteditable: "true" }))).toBe(true);
  });

  it("is false on the page, a button or a checkbox, where Cmd-Z undoes the last mark", () => {
    expect(isTypingIn(el("div"))).toBe(false);
    expect(isTypingIn(el("button"))).toBe(false);
    expect(isTypingIn(el("input", { type: "checkbox" }))).toBe(false);
    expect(isTypingIn(el("div", { contenteditable: "false" }))).toBe(false);
    expect(isTypingIn(null)).toBe(false);
  });
});

describe("isUndoKey", () => {
  const key = (k: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>>) => ({ key: k, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
  it("is Cmd-Z or Ctrl-Z, not redo or a plain z", () => {
    expect(isUndoKey(key("z", { metaKey: true }))).toBe(true);
    expect(isUndoKey(key("Z", { ctrlKey: true }))).toBe(true);
    expect(isUndoKey(key("z", { metaKey: true, shiftKey: true }))).toBe(false);
    expect(isUndoKey(key("z", {}))).toBe(false);
  });
});

describe("nextRadio", () => {
  it("moves on with right and down, back with left and up, round at the ends", () => {
    expect(nextRadio("ArrowRight", 0, 3)).toBe(1);
    expect(nextRadio("ArrowDown", 2, 3)).toBe(0);
    expect(nextRadio("ArrowLeft", 0, 3)).toBe(2);
    expect(nextRadio("ArrowUp", 1, 3)).toBe(0);
  });

  it("goes to the first and last with Home and End, and ignores other keys", () => {
    expect(nextRadio("Home", 2, 3)).toBe(0);
    expect(nextRadio("End", 0, 3)).toBe(2);
    expect(nextRadio("Enter", 0, 3)).toBeUndefined();
    expect(nextRadio("ArrowRight", 0, 0)).toBeUndefined();
  });
});
