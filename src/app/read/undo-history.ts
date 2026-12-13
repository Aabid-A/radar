import type { Step } from "./marks-by-page";

/**
 * Two steps as one: marks the second takes away that the first added cancel out, so undoing the whole brings back
 * what the first removed.
 */
function merged(first: Step, second: Step): Step {
  const addedFirst = new Set(first.added.map((m) => m.id));
  const removedSecond = new Set(second.removed.map((m) => m.id));
  return {
    added: [...first.added.filter((m) => !removedSecond.has(m.id)), ...second.added],
    removed: [...first.removed, ...second.removed.filter((m) => !addedFirst.has(m.id))],
  };
}

/**
 * The reader's undo history. Steps pushed one after another with the same `run` key (a run of arrow presses through
 * an open highlight's colours) are kept as one step; any other step, or an undo, ends the run.
 */
export class UndoHistory {
  private steps: Step[] = [];
  private run: string | undefined;

  get size(): number {
    return this.steps.length;
  }

  push(step: Step, run?: string): void {
    const last = this.steps.at(-1);
    if (run !== undefined && run === this.run && last) this.steps[this.steps.length - 1] = merged(last, step);
    else this.steps.push(step);
    this.run = run;
  }

  pop(): Step | undefined {
    this.run = undefined;
    return this.steps.pop();
  }
}
