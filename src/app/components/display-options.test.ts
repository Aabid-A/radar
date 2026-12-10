import { describe, expect, it } from "vitest";
import { DEFAULTS, optionAttributes, parseOptions } from "./display-options";

describe("display options", () => {
  it("defaults to system theme", () => {
    expect(parseOptions(null)).toEqual(DEFAULTS);
    expect(DEFAULTS.theme).toBe("system");
  });
  it("ignores corrupt or invalid storage", () => {
    expect(parseOptions("{nope")).toEqual(DEFAULTS);
    expect(parseOptions('{"theme":"neon","density":5,"authors":"x"}')).toEqual(DEFAULTS);
    expect(parseOptions("null")).toEqual(DEFAULTS);
  });
  it("keeps valid choices", () => {
    const o = parseOptions('{"theme":"dark","density":"compact","authors":false,"reasons":true}');
    expect(o).toEqual({ theme: "dark", density: "compact", authors: false, reasons: true });
    expect(optionAttributes(o)).toEqual({
      "data-theme": "dark",
      "data-density": "compact",
      "data-authors": "off",
      "data-reasons": "open",
    });
  });
});
