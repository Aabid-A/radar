import { describe, expect, it } from "vitest";
import { MARK_LIMITS, parseMark, type PageRect, type TextHighlight } from "@/pdf/marks";
import { highlightAt, highlightText, lineRects, textHighlight } from "./text-highlight";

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

describe("highlightAt", () => {
  const h = (id: string, rects: PageRect[]): TextHighlight => ({ id, page: 1, kind: "text-highlight", colour: "yellow", rects, text: id });

  it("finds the highlight under a spot, the newest where two overlap", () => {
    const older = h("a", [[10, 10, 100, 10]]);
    const newer = h("b", [[50, 10, 100, 10]]);
    expect(highlightAt([older, newer], [20, 15])).toEqual({ highlight: older, line: 0 });
    expect(highlightAt([older, newer], [60, 15])).toEqual({ highlight: newer, line: 0 });
    expect(highlightAt([older, newer], [60, 30])).toBeUndefined();
  });

  it("says which line of a highlight is under the spot", () => {
    const two = h("c", [[10, 10, 100, 10], [10, 22, 60, 10]]);
    expect(highlightAt([two], [30, 25])).toEqual({ highlight: two, line: 1 });
  });
});
