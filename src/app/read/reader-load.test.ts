import { describe, expect, it } from "vitest";
import { LOAD_PROBLEMS, loadFailure, loadingText } from "./reader-load";

describe("loadFailure", () => {
  it("blames this device or Radar, not arXiv, when Radar gives no answer", () => {
    expect(loadFailure(undefined, false)).toBe("offline");
    expect(loadFailure(undefined, true)).toBe("radar-unreachable");
  });

  it("blames Radar for an error of its own", () => {
    expect(loadFailure({ status: 500 }, true)).toBe("radar-error");
    expect(loadFailure({ status: 503 }, true)).toBe("radar-error");
  });

  it("blames arXiv only when Radar says arXiv couldn't be reached", () => {
    expect(loadFailure({ status: 502 }, true)).toBe("arxiv-unreachable");
    expect(loadFailure({ status: 404 }, true)).toBe("not-at-source");
    expect(loadFailure({ status: 403 }, true)).toBe("unreadable");
  });
});

describe("LOAD_PROBLEMS", () => {
  it("says plainly when Radar itself can't be reached, with no word of arXiv being down", () => {
    for (const f of ["offline", "radar-unreachable", "radar-error"] as const) {
      expect(LOAD_PROBLEMS[f].message).toMatch(/Radar/);
      expect(LOAD_PROBLEMS[f].message).not.toMatch(/arXiv couldn't/);
      expect(LOAD_PROBLEMS[f].retry).toBe(true);
    }
  });
});

describe("LOAD_PROBLEMS' wording", () => {
  it("never points at a link 'above': at the iPad's width the toolbar shows arXiv only as an icon", () => {
    for (const { message } of Object.values(LOAD_PROBLEMS)) expect(message).not.toMatch(/above/);
  });
});

describe("loadingText", () => {
  it("speaks of arXiv only when Radar has no copy yet", () => {
    expect(loadingText(true)).not.toMatch(/arXiv/);
    expect(loadingText(false)).toMatch(/arXiv/);
  });
});
