/** One touch as a touch event reports it: where it is, and whether it is the Pencil's ("stylus") or a finger's. */
export type TouchPoint = { id: number; x: number; y: number; stylus: boolean };

/** The fingers of a tap all go down within this many milliseconds of the first. */
export const DOWN_TOGETHER_MS = 150;
/** ...and all lift within this many of the first going down: longer is a rest or a hold, not a tap. */
export const TAP_MAX_MS = 350;
/** How far, in CSS pixels, a finger of a tap may wander: further is a scroll or a pinch. */
export const TAP_MOVE_PX = 12;

/**
 * Tells a tap of several fingers at once (two to undo, as in other note apps) from everything else fingers do on the
 * page: a pinch or a two-finger scroll moves, fingers resting while the Pencil draws stay down too long and share the
 * screen with the Pencil, and fingers that come and go one by one aren't together. Fed the page's touch events as they
 * come; it never stops one, so scrolling and pinching go on as before.
 */
export class FingerTaps {
  private fingers = new Map<number, { x: number; y: number }>();
  private pencils = new Set<number>();
  private start = 0;
  private most = 0;
  private lifting = false;
  private spoiled = false;

  /** Touches that went down (a touchstart's changed touches). */
  down(touches: readonly TouchPoint[], time: number): void {
    for (const t of touches) {
      if (t.stylus) {
        this.pencils.add(t.id);
        this.spoiled = true;
        continue;
      }
      if (this.fingers.size === 0 && !this.lifting) {
        this.start = time;
        this.most = 0;
        this.spoiled = this.pencils.size > 0;
      }
      // a finger down after another has lifted, or long after the first: no tap together
      if (this.lifting || time - this.start > DOWN_TOGETHER_MS) this.spoiled = true;
      this.fingers.set(t.id, { x: t.x, y: t.y });
      this.most = Math.max(this.most, this.fingers.size);
    }
  }

  /** Touches that moved (a touchmove's changed touches). */
  move(touches: readonly TouchPoint[]): void {
    for (const t of touches) {
      const from = this.fingers.get(t.id);
      if (from && Math.hypot(t.x - from.x, t.y - from.y) > TAP_MOVE_PX) this.spoiled = true;
    }
  }

  /**
   * Touches that lifted (a touchend's changed touches), or were taken by the system (`cancelled`, a touchcancel's).
   * When the last finger lifts, says how many fingers tapped together, or 0 when it was no tap.
   */
  up(touches: readonly TouchPoint[], time: number, cancelled = false): number {
    let ended = false;
    for (const t of touches) {
      if (this.pencils.delete(t.id)) continue;
      if (!this.fingers.has(t.id)) continue;
      this.move([t]);
      this.fingers.delete(t.id);
      this.lifting = true;
      ended = true;
    }
    if (cancelled || time - this.start > TAP_MAX_MS) this.spoiled = true;
    if (!ended || this.fingers.size > 0) return 0;
    this.lifting = false;
    return this.spoiled || this.most < 2 ? 0 : this.most;
  }

  /** Forgets every touch: one whose end the page never heard of would otherwise spoil every later tap. */
  reset(): void {
    this.fingers.clear();
    this.pencils.clear();
    this.lifting = false;
    this.spoiled = false;
  }
}

/**
 * Whether a tap of `fingers` undoes: two fingers, and no note open (`noteOpen`), even when its text box doesn't have
 * the focus, nor typing anywhere else (`typing`). An open note is being worked on; an undo under it would take back
 * some other mark unseen.
 */
export function tapUndoes(fingers: number, at: { noteOpen: boolean; typing: boolean }): boolean {
  return fingers === 2 && !at.noteOpen && !at.typing;
}
