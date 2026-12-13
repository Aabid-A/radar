import { describe, expect, it } from "vitest";
import type { Mark } from "@/pdf/marks";
import { applyStep, groupByPage, reverse, storedWithUnsaved, withMarks } from "./marks-by-page";

const m = (id: string, page = 1): Mark => ({ id, page, kind: "pen", colour: "ink", size: 2, points: [[0, 0, 0.5]] });

describe("marks by page", () => {
  it("keeps the arrays of pages that didn't change", () => {
    const pages = groupByPage([m("a", 1), m("b", 2)]);
    const next = withMarks(pages, [m("c", 2)]);
    expect(next.get(1)).toBe(pages.get(1));
    expect(next.get(2)?.map((x) => x.id)).toEqual(["b", "c"]);
  });

  it("puts a mark back in its place when an erase is undone", () => {
    const pages = groupByPage([m("a"), m("b"), m("c")]);
    const erase = { added: [], removed: [m("b")] };
    const erased = applyStep(pages, erase);
    expect(erased.get(1)?.map((x) => x.id)).toEqual(["a", "c"]);
    expect(applyStep(erased, reverse(erase)).get(1)?.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("undoes a stroke", () => {
    const draw = { added: [m("a")], removed: [] };
    expect(applyStep(applyStep(groupByPage([]), draw), reverse(draw)).get(1)).toEqual([]);
  });
});

describe("storedWithUnsaved", () => {
  it("shows another device's marks and keeps this device's unsaved ones on top", () => {
    const pages = storedWithUnsaved([m("a"), m("other")], [{ add: [m("mine")], remove: [] }, { add: [], remove: ["a"] }]);
    expect(pages.get(1)?.map((x) => x.id)).toEqual(["mine", "other"]);
  });

  it("is the server's marks when nothing is unsaved", () => {
    expect(storedWithUnsaved([m("a", 2)], []).get(2)?.map((x) => x.id)).toEqual(["a"]);
  });
});
