import { describe, expect, it } from "vitest";
import type { TextHighlight } from "@/pdf/marks";
import { UndoHistory } from "./undo-history";

const h = (colour: TextHighlight["colour"]): TextHighlight => ({ id: "h1", page: 1, kind: "text-highlight", colour, rects: [[10, 10, 50, 10]], text: "w" });
const recolour = (from: TextHighlight, to: TextHighlight) => ({ added: [to], removed: [from] });

describe("UndoHistory", () => {
  it("keeps a run of recolours of one open highlight as one step, back to the colour it had", () => {
    const history = new UndoHistory();
    history.push(recolour(h("yellow"), h("green")), "recolour h1 #1");
    history.push(recolour(h("green"), h("pink")), "recolour h1 #1");
    history.push(recolour(h("pink"), h("green")), "recolour h1 #1");
    expect(history.size).toBe(1);
    expect(history.pop()).toEqual({ added: [h("green")], removed: [h("yellow")] });
    expect(history.size).toBe(0);
  });

  it("keeps steps apart with no run, another run, or an undo between them", () => {
    const history = new UndoHistory();
    history.push(recolour(h("yellow"), h("green")), "recolour h1 #1");
    history.push(recolour(h("green"), h("pink")), "recolour h1 #2");
    history.push(recolour(h("pink"), h("yellow")));
    expect(history.size).toBe(3);
    history.pop();
    history.push(recolour(h("pink"), h("green")), "recolour h1 #2");
    expect(history.size).toBe(3);
  });

  it("keeps a run that ends where it began as a step that changes nothing", () => {
    const history = new UndoHistory();
    history.push(recolour(h("yellow"), h("green")), "run");
    history.push(recolour(h("green"), h("yellow")), "run");
    expect(history.pop()).toEqual({ added: [h("yellow")], removed: [h("yellow")] });
  });
});
