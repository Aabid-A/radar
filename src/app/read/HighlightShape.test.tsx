import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { roundedRectPath } from "@/pdf/mark-shapes";
import { highlightOutline } from "./highlight-outline";
import type { TextHighlight } from "@/pdf/marks";
import { HighlightOutline, HighlightShape } from "./HighlightShape";

const highlight: TextHighlight = { id: "h1", page: 1, kind: "text-highlight", colour: "yellow", rects: [[40, 60, 100, 12], [20, 76, 120, 12]], text: "words" };
const ds = (markup: string) => [...markup.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

describe("a text highlight on the page", () => {
  it("draws its lines with the export's rounded rectangles", () => {
    expect(ds(renderToStaticMarkup(createElement(HighlightShape, { highlight })))).toEqual(highlight.rects.map(roundedRectPath));
  });

  it("is edged, when open, by one outline round the whole highlight", () => {
    const markup = renderToStaticMarkup(createElement(HighlightOutline, { highlight }));
    expect(ds(markup)).toEqual([highlightOutline(highlight.rects)]);
    expect(ds(markup)[0]!.match(/M/g)).toHaveLength(1);
  });
});
