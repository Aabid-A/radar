import { describe, expect, it } from "vitest";
import { MARK_LIMITS, parseMark, type PageRect, type TextHighlight } from "@/pdf/marks";
import { highlightAt, highlightText, leadingWordEnd, lineRects, menuSpot, selectionAfterChange, textHighlight, trailingWordStart, wordEnd, wordStart } from "./text-highlight";

const letter = { width: 612, height: 792 };

describe("lineRects", () => {
  it("joins the words of a line into one rectangle", () => {
    // three spans on one line, a space's gap apart, of slightly different heights
    const words: PageRect[] = [
      [72, 100, 40, 10],
      [114, 100.5, 30, 9.5],
      [146, 99.8, 50, 10.2],
    ];
    expect(lineRects(words, letter)).toEqual([[72, 99.8, 124, 10.2]]);
  });

  it("keeps one rectangle per line across lines, top to bottom", () => {
    const boxes: PageRect[] = [
      [72, 112, 200, 10], // second line, given first
      [150, 100, 122, 10],
      [72, 124, 60, 10],
    ];
    expect(lineRects(boxes, letter)).toEqual([
      [150, 100, 122, 10],
      [72, 112, 200, 10],
      [72, 124, 60, 10],
    ]);
  });

  it("splits a line where a column's gap runs through it", () => {
    // the end of the left column and the start of the right one, on the same line
    const boxes: PageRect[] = [
      [200, 700, 96, 10],
      [316, 700, 80, 10],
    ];
    expect(lineRects(boxes, letter)).toEqual([
      [200, 700, 96, 10],
      [316, 700, 80, 10],
    ]);
  });

  it("leaves out line breaks and cuts away what is off the page", () => {
    const boxes: PageRect[] = [
      [300, 100, 0, 10], // a <br>
      [600, 100, 40, 10], // runs past the right edge
      [-5, 300, 20, 10],
    ];
    expect(lineRects(boxes, letter)).toEqual([
      [600, 100, 12, 10],
      [0, 300, 15, 10],
    ]);
  });

  it("gives nothing for nothing selected", () => expect(lineRects([], letter)).toEqual([]));
});

describe("snapping a selection to whole words", () => {
  const line = "a render of the reference does.";

  it("moves a start inside a word back to the word's start, and an end inside one on to its end", () => {
    expect(wordStart(line, 5)).toBe(2); // "ren|der" -> "|render"
    expect(wordEnd(line, 5)).toBe(8); // "ren|der" -> "render|"
  });

  it("leaves an edge that is already between words", () => {
    expect(wordStart(line, 2)).toBe(2);
    expect(wordEnd(line, 8)).toBe(8);
    expect(wordEnd(line, 9)).toBe(9); // just past the space
  });

  it("never takes in the punctuation after a word", () => expect(wordEnd(line, 29)).toBe(30)); // "doe|s." -> "does|."

  it("finds the word a run of text ends or starts with, for a word split over two runs", () => {
    expect(trailingWordStart("the pose drive")).toBe(9);
    expect(trailingWordStart("the pose ")).toBe(9);
    expect(leadingWordEnd("s a 3D Gaussian")).toBe(1);
    expect(leadingWordEnd(" a 3D")).toBe(0);
  });
});

describe("highlightText", () => {
  it("makes runs of spaces, line breaks and control characters one space", () => {
    expect(highlightText("  Attention is\nall you\u0000 need.\t")).toBe("Attention is all you need.");
  });

  it("cuts long text at the limit with an ellipsis, never inside a character", () => {
    const cut = highlightText("a".repeat(MARK_LIMITS.highlightText - 2) + "😀".repeat(10));
    expect(cut.length).toBeLessThanOrEqual(MARK_LIMITS.highlightText);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.isWellFormed()).toBe(true);
  });
});

describe("textHighlight", () => {
  const at = { id: "h1", page: 3, colour: "green" as const, size: letter };

  it("keeps the lines and the words, by position on the page, as the server keeps them", () => {
    const h = textHighlight(at, [[72.123, 100, 40, 10], [72, 112, 30, 10]], "Scaling laws\nfor reading");
    const expected: TextHighlight = { id: "h1", page: 3, kind: "text-highlight", colour: "green", rects: [[72.12, 100, 40, 10], [72, 112, 30, 10]], text: "Scaling laws for reading" };
    expect(h).toEqual(expected);
    expect(parseMark(h)).toEqual(expected);
  });

  it("says when nothing on the page was selected", () => expect(textHighlight(at, [[10, 10, 0, 0]], "")).toBe("empty"));

  it("says when a selection has more lines than one highlight holds", () => {
    const lines = Array.from({ length: MARK_LIMITS.highlightRects + 1 }, (_, i): PageRect => [10, i * 1.5, 50, 1]);
    expect(textHighlight({ ...at, size: { width: 612, height: 5000 } }, lines, "many")).toBe("too-many-lines");
  });
});

describe("selectionAfterChange", () => {
  it("drops the too-long hint once the selection changes, so a shorter one can be highlighted", () => {
    expect(selectionAfterChange("a:0-b:9", "a:0-c:4")).toBe("selected");
  });

  it("keeps the hint while the selection found too long stays", () => {
    expect(selectionAfterChange("a:0-c:4", "a:0-c:4")).toBe("too-many-lines");
  });

  it("says words are selected, or none", () => {
    expect(selectionAfterChange("a:0-b:9", null)).toBe("selected");
    expect(selectionAfterChange(null, "a:0-c:4")).toBe("none");
  });
});

describe("highlightAt", () => {
  const h = (id: string, rects: PageRect[]): TextHighlight => ({ id, page: 1, kind: "text-highlight", colour: "yellow", rects, text: id });

  it("finds the highlight under a spot, the newest where two overlap", () => {
    const older = h("a", [[10, 10, 100, 10]]);
    const newer = h("b", [[50, 10, 100, 10]]);
    expect(highlightAt([older, newer], [20, 15])).toBe(older);
    expect(highlightAt([older, newer], [60, 15])).toBe(newer);
    expect(highlightAt([older, newer], [60, 30])).toBeUndefined();
  });

});

describe("menuSpot", () => {
  const h = (rects: PageRect[]): TextHighlight => ({ id: "h", page: 1, kind: "text-highlight", colour: "yellow", rects, text: "t" });
  // the menu's size and spacing in page units, as at the iPad's width
  const menu = { height: 40, gap: 5, margin: 6 };

  it("opens below the lowest line, clear of every line", () => {
    // across a column: the right column's lines come first, the left column's lowest line last
    const across = h([[316, 90, 80, 10], [316, 102, 236, 10], [72, 600, 236, 10], [72, 612, 120, 10]]);
    expect(menuSpot(across, letter, menu)).toEqual({ side: "below", x: 132, top: 627 });
  });

  it("opens above the highest line when there is no room below it on the page", () => {
    const low = h([[72, 730, 236, 10], [72, 742, 100, 10]]);
    expect(menuSpot(low, letter, menu)).toEqual({ side: "above", x: 190, top: 685 });
  });

  it("stays on the page when there is room neither below nor above the highlight", () => {
    const whole = h([[72, 20, 468, 10], [72, 400, 468, 10], [72, 770, 468, 10]]);
    const spot = menuSpot(whole, letter, menu);
    expect(spot.top).toBeGreaterThanOrEqual(menu.margin);
    expect(spot.top + menu.height).toBeLessThanOrEqual(letter.height - menu.margin);
  });

  it("opens below rather than under the toolbar, where the page's top is scrolled up behind it", () => {
    // no room below on the page, and the screen shows the page from 700 down: above would sit under the toolbar
    const low = h([[72, 730, 236, 10], [72, 742, 100, 10]]);
    const spot = menuSpot(low, letter, { ...menu, visible: { top: 700, bottom: 792 } });
    expect(spot.top).toBeGreaterThanOrEqual(700);
    expect(spot.top + menu.height).toBeLessThanOrEqual(letter.height - menu.margin);
  });

  it("opens above when below would be off the foot of the screen", () => {
    const mid = h([[72, 400, 236, 10]]);
    expect(menuSpot(mid, letter, { ...menu, visible: { top: 100, bottom: 430 } })).toEqual({ side: "above", x: 190, top: 355 });
  });

  it("opens below a highlight near the top of the page, never above the page's edge", () => {
    const top = h([[72, 12, 236, 10]]);
    expect(menuSpot(top, letter, menu)).toEqual({ side: "below", x: 190, top: 27 });
  });
});
