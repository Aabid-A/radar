import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, errorMessage } from "./messages";

describe("errorMessage", () => {
  it("shows fixed text for known codes only", () => {
    expect(errorMessage("busy")).toBe(ERROR_MESSAGES.busy);
    expect(errorMessage("Your account is locked. Call +1 555 0100")).toBeUndefined();
    expect(errorMessage("toString")).toBeUndefined();
    expect(errorMessage(undefined)).toBeUndefined();
  });
});
