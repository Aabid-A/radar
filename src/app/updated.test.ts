import { describe, expect, it } from "vitest";
import { formatUpdated } from "./updated";

const now = new Date("2026-12-12T12:00:00Z");

describe("formatUpdated", () => {
  it("says today, yesterday or the date, with the time", () => {
    expect(formatUpdated("2026-12-12T06:31:00Z", now, "UTC")).toBe("Updated today at 06:31");
    expect(formatUpdated("2026-12-11T22:05:00Z", now, "UTC")).toBe("Updated yesterday at 22:05");
    expect(formatUpdated("2026-12-09T06:31:00Z", now, "UTC")).toBe("Updated 9 December at 06:31");
  });

  it("uses the reader's time zone for the day", () => {
    // 23:30 UTC on the 11th is already the 12th in Berlin
    expect(formatUpdated("2026-12-11T23:30:00Z", now, "Europe/Berlin")).toBe("Updated today at 00:30");
  });
});
