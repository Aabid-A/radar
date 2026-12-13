import { describe, expect, it } from "vitest";
import { ERASER_RADIUS_PX, hoverPreview, STROKE_SIZE } from "./tool";

describe("the hovering Pencil's preview", () => {
  it("is the pen's tip in its colour, at the page's zoom", () => {
    expect(hoverPreview({ kind: "pen", colour: "red" }, 2)).toEqual({ shape: "dot", width: STROKE_SIZE.pen * 2, height: STROKE_SIZE.pen * 2, colour: "red", seeThrough: false });
  });

  it("keeps the pen's tip visible when zoomed far out", () => {
    expect(hoverPreview({ kind: "pen", colour: "ink" }, 0.5).width).toBe(4);
  });

  it("is the highlighter's width, see-through", () => {
    const p = hoverPreview({ kind: "highlighter", colour: "yellow" }, 1.5);
    expect(p).toMatchObject({ shape: "dot", width: STROKE_SIZE.highlighter * 1.5, colour: "yellow", seeThrough: true });
  });

  it("shows the eraser's reach, the same on screen at any zoom", () => {
    expect(hoverPreview({ kind: "eraser" }, 1)).toEqual(hoverPreview({ kind: "eraser" }, 3));
    expect(hoverPreview({ kind: "eraser" }, 1)).toMatchObject({ shape: "ring", width: 2 * ERASER_RADIUS_PX });
  });

  it("is a caret a line high with the text tool, and a note's spot with the note tool", () => {
    expect(hoverPreview({ kind: "text", colour: "green" }, 2)).toMatchObject({ shape: "caret", height: 22, colour: "green" });
    expect(hoverPreview({ kind: "note" }, 2)).toMatchObject({ shape: "dot", colour: "note" });
  });
});
