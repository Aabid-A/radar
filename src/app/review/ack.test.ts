import { describe, expect, it } from "vitest";
import { ackLine } from "./ack";

describe("ackLine", () => {
  it("says when a question comes back", () => {
    expect(ackLine({ kind: "got", days: 3 })).toBe("Got it, see you in 3 days.");
    expect(ackLine({ kind: "got", days: 1 })).toBe("Got it, see you tomorrow.");
    expect(ackLine({ kind: "missed" })).toBe("Back tomorrow.");
  });

  it("says in plain words when an answer wasn't kept", () => {
    expect(ackLine({ kind: "not-due" })).toBe("That question was already answered today, so nothing changed.");
    expect(ackLine({ kind: "failed" })).toBe("Couldn't save that answer. Try again.");
  });
});
