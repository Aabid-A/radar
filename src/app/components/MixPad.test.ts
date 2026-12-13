import { describe, expect, it } from "vitest";
import { placeAt } from "./MixPad";

describe("a territory's name on the mix map", () => {
  it("stays where its territory is when no mark is near", () => {
    expect(placeAt({ x: 50, y: 50 }, [{ x: 10, y: 10 }])).toEqual({ x: 50, y: 50 });
  });

  it("moves off a starting point's mark it would cover, and stays inside the map", () => {
    expect(placeAt({ x: 50, y: 52 }, [{ x: 50, y: 50 }])).toEqual({ x: 50, y: 59 });
    expect(placeAt({ x: 50, y: 48 }, [{ x: 50, y: 50 }])).toEqual({ x: 50, y: 41 });
    expect(placeAt({ x: 5, y: 2 }, [{ x: 20, y: 10 }])).toEqual({ x: 20, y: 19 });
  });

  it("never moves a name back onto a mark it already cleared", () => {
    const marks = [{ x: 50, y: 47 }, { x: 50, y: 56 }];
    const at = placeAt({ x: 50, y: 50 }, marks);
    for (const m of marks) expect(Math.abs(m.x - at.x) >= 18 || Math.abs(m.y - at.y) >= 9).toBe(true);
  });
});
