import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNoteAutosave, type NoteStatus } from "./note-autosave";

function setup(initial = "", save = vi.fn<(text: string) => Promise<boolean>>(async () => true)) {
  const send = vi.fn();
  const statuses: NoteStatus[] = [];
  const autosave = createNoteAutosave({ initial, save, send, onStatus: (s) => statuses.push(s), pauseMs: 800 });
  return { autosave, save, send, statuses };
}

describe("note autosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves once typing pauses, with the newest text", async () => {
    const { autosave, save, statuses } = setup();
    autosave.change("a");
    await vi.advanceTimersByTimeAsync(500);
    autosave.change("ab");
    await vi.advanceTimersByTimeAsync(799);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save.mock.calls).toEqual([["ab"]]);
    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("saves pending text at once when the reader leaves, without waiting for the pause", async () => {
    const { autosave, save } = setup();
    autosave.change("typed just before going back");
    await autosave.flush();
    expect(save.mock.calls).toEqual([["typed just before going back"]]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("hands pending text to send when the page unloads, once", async () => {
    const { autosave, save, send } = setup();
    autosave.change("closing the tab");
    autosave.leave();
    autosave.leave();
    await vi.advanceTimersByTimeAsync(1000);
    expect(send.mock.calls).toEqual([["closing the tab"]]);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves nothing when the text is unchanged", async () => {
    const { autosave, save, send } = setup("kept");
    autosave.change("kept!");
    autosave.change("kept");
    await vi.advanceTimersByTimeAsync(1000);
    await autosave.flush();
    autosave.leave();
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("reports an error and retries on the next flush", async () => {
    const save = vi.fn<(text: string) => Promise<boolean>>(async () => true).mockRejectedValueOnce(new Error("offline"));
    const { autosave, statuses } = setup("", save);
    autosave.change("idea");
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses).toEqual(["saving", "error"]);
    await autosave.flush();
    expect(save.mock.calls).toEqual([["idea"], ["idea"]]);
    expect(statuses).toEqual(["saving", "error", "saving", "saved"]);
  });

  it("stays quiet when a blank note isn't kept", async () => {
    const { autosave, statuses } = setup("x", vi.fn<(text: string) => Promise<boolean>>(async () => false));
    autosave.change("");
    await autosave.flush();
    expect(statuses).toEqual(["saving", "idle"]);
  });

  it("takes a note changed on another device only when nothing here is unstored", async () => {
    let finish!: (ok: boolean) => void;
    const { autosave, save } = setup("old", vi.fn(() => new Promise<boolean>((r) => (finish = r))));
    expect(autosave.pending()).toBe(false);
    expect(autosave.adopt("from the iPad")).toBe(true);
    // the adopted note counts as stored: nothing to save
    await autosave.flush();
    expect(save).not.toHaveBeenCalled();

    autosave.change("typing here");
    expect(autosave.pending()).toBe(true);
    expect(autosave.adopt("newer from the iPad")).toBe(false);
    const saving = autosave.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(autosave.pending()).toBe(true); // still being saved
    finish(true);
    await saving;
    expect(autosave.pending()).toBe(false);
    expect(save.mock.calls).toEqual([["typing here"]]);
  });
});
