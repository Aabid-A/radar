import { describe, expect, it } from "vitest";
import { MARK_LIMITS, parseMark, type Note } from "@/pdf/marks";
import { applyStep, groupByPage, reverse, type MarksByPage, type Step } from "./marks-by-page";
import { closed, deleted, newNote, openNote, typed, type NoteOutcome, type NoteSession } from "./note-session";

const note = (text: string): Note => ({ id: "n1", page: 1, kind: "note", x: 100, y: 200, text });

/** Types each text in turn, as key presses would, keeping the saves made along the way. */
function typeAll(session: NoteSession, texts: string[]): { session: NoteSession; quiet: Step[] } {
  const quiet: Step[] = [];
  for (const t of texts) {
    const next = typed(session, t);
    session = next.session;
    if (next.outcome.quiet) quiet.push(next.outcome.quiet);
    expect(next.outcome.undoable).toBeUndefined();
  }
  return { session, quiet };
}

const run = (pages: MarksByPage, ...steps: (Step | undefined)[]) => steps.reduce((p, s) => (s ? applyStep(p, s) : p), pages);
const texts = (pages: MarksByPage) => (pages.get(1) ?? []).map((m) => (m.kind === "note" ? m.text : m.id));

describe("a note's session", () => {
  it("keeps typed text within what the server takes, as iPad Safari's maxLength counts an emoji as one", () => {
    // 3,999 letters and a pasted emoji (two UTF-16 units): one unit past the server's limit
    const pasted = `${"a".repeat(MARK_LIMITS.noteText - 1)}😀😀`;
    const { session, outcome } = typed(newNote(note("")), pasted);
    expect(session.note.text.length).toBeLessThanOrEqual(MARK_LIMITS.noteText);
    // never half an emoji
    expect(session.note.text).toBe("a".repeat(MARK_LIMITS.noteText - 1));
    expect(parseMark(outcome.quiet!.added[0])).toEqual(outcome.quiet!.added[0]);
    // emoji up to the limit stay whole
    expect(typed(newNote(note("")), "😀".repeat(2500)).session.note.text).toBe("😀".repeat(MARK_LIMITS.noteText / 2));
  });

  it("places a new note as one undo step, however many keys were typed", () => {
    const { session, quiet } = typeAll(newNote(note("")), ["S", "Se", "See"]);
    // each key saves the text so far, so a tab closed mid-note keeps it
    expect(quiet.map((s) => (s.added[0] as Note).text)).toEqual(["S", "Se", "See"]);
    const out = closed(session);
    expect(out).toEqual({ undoable: { added: [note("See")], removed: [] } });
    const placed = run(groupByPage([]), ...quiet, out.undoable);
    expect(texts(placed)).toEqual(["See"]);
    expect(texts(run(placed, reverse(out.undoable!)))).toEqual([]);
  });

  it("discards a new note closed empty, taking back text typed and then deleted", () => {
    expect(closed(newNote(note("")))).toEqual({});
    const { session, quiet } = typeAll(newNote(note("")), ["a", ""]);
    const out = closed(session);
    expect(out.undoable).toBeUndefined();
    expect(texts(run(groupByPage([]), ...quiet, out.quiet))).toEqual([]);
  });

  it("edits a note as one step that undoes to the text it had when opened", () => {
    const before = groupByPage([note("old")]);
    const { session, quiet } = typeAll(openNote(note("old")), ["ol", "o", "on", "one"]);
    const out = closed(session);
    expect(out).toEqual({ undoable: { added: [note("one")], removed: [note("old")] } });
    const after = run(before, ...quiet, out.undoable);
    expect(texts(after)).toEqual(["one"]);
    expect(texts(run(after, reverse(out.undoable!)))).toEqual(["old"]);
  });

  it("leaves no step when the text ends as it began", () => {
    const { session } = typeAll(openNote(note("same")), ["sam", "same"]);
    expect(closed(session)).toEqual({});
  });

  it("deletes a note emptied and closed, and undo brings it back", () => {
    const { session, quiet } = typeAll(openNote(note("gone")), ["", " "]);
    expect(quiet).toEqual([]);
    const out = closed(session);
    expect(out).toEqual({ undoable: { added: [], removed: [note("gone")] } });
    const after = run(groupByPage([note("gone")]), out.undoable);
    expect(texts(after)).toEqual([]);
    expect(texts(run(after, reverse(out.undoable!)))).toEqual(["gone"]);
  });

  it("deletes with Delete, undoing to the note as it was opened", () => {
    const { session, quiet } = typeAll(openNote(note("keep")), ["keep it"]);
    const out: NoteOutcome = deleted(session);
    const after = run(groupByPage([note("keep")]), ...quiet, out.undoable);
    expect(texts(after)).toEqual([]);
    expect(texts(run(after, reverse(out.undoable!)))).toEqual(["keep"]);
  });

  it("discards a new note with Discard, taking back what typing saved", () => {
    expect(deleted(newNote(note("")))).toEqual({});
    const { session, quiet } = typeAll(newNote(note("")), ["draft"]);
    const out = deleted(session);
    expect(out.undoable).toBeUndefined();
    expect(texts(run(groupByPage([]), ...quiet, out.quiet))).toEqual([]);
  });
});
