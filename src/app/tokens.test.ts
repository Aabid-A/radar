import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

const files = cssFiles(__dirname).filter((f) => !f.endsWith("tokens.css"));

describe("design tokens", () => {
  it("finds the stylesheets to check", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("keeps hex colours, px/ms/s values out of CSS other than tokens.css", () => {
    const offenders: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (line.trim().startsWith("@media")) return; // breakpoints can't use variables
          if (/#[0-9a-fA-F]{3,8}\b|\d(px|ms|s)\b/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
