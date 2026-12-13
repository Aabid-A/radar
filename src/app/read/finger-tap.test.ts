import { describe, expect, it } from "vitest";
import { FingerTaps, TAP_MAX_MS, TAP_MOVE_PX, tapUndoes, type TouchPoint } from "./finger-tap";

const finger = (id: number, x: number, y = 100): TouchPoint => ({ id, x, y, stylus: false });
const pencil = (id: number, x: number, y = 100): TouchPoint => ({ id, x, y, stylus: true });

/** Two fingers down together at `t`, a little apart. */
function twoDown(taps: FingerTaps, t = 0) {
  taps.down([finger(1, 100), finger(2, 160)], t);
}

describe("a tap of two fingers", () => {
  it("is a tap when both go down and lift together, barely moving", () => {
    const taps = new FingerTaps();
    taps.down([finger(1, 100)], 0);
    taps.down([finger(2, 160)], 40);
    taps.move([finger(1, 103), finger(2, 158)]);
    expect(taps.up([finger(1, 103)], 120)).toBe(0); // one finger still down
    expect(taps.up([finger(2, 158)], 150)).toBe(2);
  });

  it("counts three fingers as three", () => {
    const taps = new FingerTaps();
    taps.down([finger(1, 100), finger(2, 160), finger(3, 220)], 0);
    expect(taps.up([finger(1, 100), finger(2, 160), finger(3, 220)], 120)).toBe(3);
  });

  it("is no tap for one finger", () => {
    const taps = new FingerTaps();
    taps.down([finger(1, 100)], 0);
    expect(taps.up([finger(1, 100)], 80)).toBe(0);
  });

  it("works again for the next tap", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    expect(taps.up([finger(1, 100), finger(2, 160)], 100)).toBe(2);
    twoDown(taps, 400);
    expect(taps.up([finger(1, 100), finger(2, 160)], 500)).toBe(2);
  });
});

describe("what isn't a tap", () => {
  it("a pinch: the fingers spread apart", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    taps.move([finger(1, 90), finger(2, 170)]);
    taps.move([finger(1, 80), finger(2, 180)]);
    expect(taps.up([finger(1, 80), finger(2, 180)], 200)).toBe(0);
  });

  it("a quick pinch whose only move is in the lift", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    expect(taps.up([finger(1, 100 - TAP_MOVE_PX - 1), finger(2, 160 + TAP_MOVE_PX + 1)], 120)).toBe(0);
  });

  it("a two-finger scroll: both move the same way", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    taps.move([finger(1, 100, 60), finger(2, 160, 60)]);
    expect(taps.up([finger(1, 100, 40), finger(2, 160, 40)], 220)).toBe(0);
  });

  it("two fingers resting on the page: down too long", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    expect(taps.up([finger(1, 100), finger(2, 160)], TAP_MAX_MS + 1)).toBe(0);
  });

  it("fingers resting while the Pencil draws, even when they lift quickly", () => {
    const taps = new FingerTaps();
    taps.down([pencil(9, 300)], 0);
    twoDown(taps, 20);
    expect(taps.up([finger(1, 100), finger(2, 160)], 120)).toBe(0);
    expect(taps.up([pencil(9, 340)], 400)).toBe(0);
  });

  it("the Pencil touching down during the tap", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    taps.down([pencil(9, 300)], 50);
    expect(taps.up([finger(1, 100), finger(2, 160)], 120)).toBe(0);
  });

  it("fingers that come one after the other", () => {
    const taps = new FingerTaps();
    taps.down([finger(1, 100)], 0);
    taps.down([finger(2, 160)], 200);
    expect(taps.up([finger(1, 100), finger(2, 160)], 300)).toBe(0);
  });

  it("a finger that goes down after another lifted", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    taps.up([finger(1, 100)], 60);
    taps.down([finger(3, 120)], 80);
    expect(taps.up([finger(2, 160), finger(3, 120)], 140)).toBe(0);
  });

  it("touches the system took over (a touchcancel)", () => {
    const taps = new FingerTaps();
    twoDown(taps);
    expect(taps.up([finger(1, 100), finger(2, 160)], 100, true)).toBe(0);
  });

  it("is a tap again once the Pencil has lifted and everything was reset", () => {
    const taps = new FingerTaps();
    taps.down([pencil(9, 300)], 0);
    taps.up([pencil(9, 300)], 100);
    twoDown(taps, 500);
    expect(taps.up([finger(1, 100), finger(2, 160)], 600)).toBe(2);
  });

  it("recovers from a touch whose end never came", () => {
    const taps = new FingerTaps();
    taps.down([finger(1, 100)], 0); // its touchend is lost
    taps.reset(); // the next touchstart has no other touch on the screen
    twoDown(taps, 5_000);
    expect(taps.up([finger(1, 100), finger(2, 160)], 5_100)).toBe(2);
  });
});

describe("what a tap undoes", () => {
  const free = { noteOpen: false, typing: false };

  it("undoes on two fingers", () => {
    expect(tapUndoes(2, free)).toBe(true);
  });

  it("does nothing on one or three fingers (there is no redo)", () => {
    expect(tapUndoes(0, free)).toBe(false);
    expect(tapUndoes(3, free)).toBe(false);
  });

  it("does nothing while a note's editor is open, even with its text box not focused", () => {
    expect(tapUndoes(2, { noteOpen: true, typing: false })).toBe(false);
  });

  it("does nothing while typing in a text box", () => {
    expect(tapUndoes(2, { noteOpen: false, typing: true })).toBe(false);
  });
});
