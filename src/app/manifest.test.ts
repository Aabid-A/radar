import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";
import { themeColor } from "./theme-color";

describe("web app manifest", () => {
  const m = manifest();

  it("names the app and opens without browser chrome", () => {
    expect(m.name).toBe("Radar");
    expect(m.display).toBe("standalone");
  });

  it("takes its colours from the design tokens' background", () => {
    expect(themeColor()).toBe("#0e1013");
    expect(m.theme_color).toBe(themeColor());
    expect(m.background_color).toBe(themeColor());
  });

  it("points at icons that exist", () => {
    for (const icon of m.icons ?? []) {
      expect(existsSync(join(__dirname, icon.src.replace(/^\//, "")))).toBe(true);
    }
    expect(existsSync(join(__dirname, "apple-icon.png"))).toBe(true);
  });
});
