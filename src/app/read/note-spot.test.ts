import { describe, expect, it } from "vitest";
import type { Note } from "@/pdf/marks";
import { noteSpot } from "./note-spot";

const page = { width: 612, height: 792 };
const at = (x: number, y: number): Note => ({ id: "n", page: 1, kind: "note", x, y, text: "t" });

describe("noteSpot", () => {
  it("places the note as a share of the page, so it stays at its spot at any zoom", () => {
    expect(noteSpot(at(153, 396), page).style).toEqual({ "--note-x": "25%", "--note-y": "50%" });
  });

  it("points the tab toward the middle of the page, so a note at an edge keeps its spot", () => {
    expect(noteSpot(at(3, 400), page)).toMatchObject({ side: "right", vertical: "up" });
    expect(noteSpot(at(609, 400), page)).toMatchObject({ side: "left", vertical: "up" });
    expect(noteSpot(at(300, 3), page)).toMatchObject({ vertical: "down" });
  });
});
