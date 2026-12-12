import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function filesIn(dir: string, keep: (path: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesIn(path, keep);
    return keep(path) ? [path] : [];
  });
}

const files = filesIn(__dirname, (f) => f.endsWith(".css")).filter((f) => !f.endsWith("tokens.css"));
const pageFiles = filesIn(__dirname, (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

/** Every `--name: value;` in tokens.css's :root block, with the dark half of each light-dark() pair. */
function readDarkTokens(): Map<string, string> {
  const css = readFileSync(join(__dirname, "tokens.css"), "utf8");
  const root = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
  const dark = new Map<string, string>();
  for (const [, name = "", raw = ""] of root.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    const value = raw.trim();
    const [, darkValue = value] = /^light-dark\(\s*[^,]+?\s*,\s*([^)]+?)\s*\)$/.exec(value) ?? [];
    dark.set(name, darkValue);
  }
  return dark;
}

function resolve(tokens: Map<string, string>, name: string): string {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`no token ${name}`);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value)?.[1];
  return ref ? resolve(tokens, ref) : value;
}

/** WCAG 2 contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const channel = (i: number) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// [text or mark, background, minimum ratio]. Text needs 4.5:1; control edges and dots 3:1.
const DARK_PAIRS: [string, string, number][] = [
  ["--ink", "--bg", 4.5],
  ["--ink", "--surface", 4.5],
  ["--ink-soft", "--bg", 4.5],
  ["--muted", "--bg", 4.5],
  ["--muted", "--surface", 4.5],
  ["--faint", "--bg", 4.5],
  ["--accent", "--bg", 4.5],
  ["--accent", "--surface", 4.5],
  ["--link", "--bg", 4.5],
  ["--link-hover", "--bg", 4.5],
  ["--on-primary", "--primary", 4.5],
  ["--map-label", "--map-tone-0", 4.5],
  ["--map-label", "--map-tone-1", 4.5],
  ["--map-label", "--map-tone-2", 4.5],
  ["--map-label", "--map-tone-3", 4.5],
  ["--map-label", "--map-here", 4.5],
  ["--line-control", "--bg", 3],
  ["--line-control", "--surface", 3],
  ["--dot-empty", "--bg", 3],
  ["--dot-filled", "--bg", 3],
];

describe("design tokens", () => {
  it("finds the stylesheets and pages to check", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(pageFiles.length).toBeGreaterThan(0);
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

  it("keeps colours out of the pages and components", () => {
    const offenders: string[] = [];
    for (const file of pageFiles) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/["'`][^"'`]*(#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch)\()/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it("starts dark: the cinematic dark look is the default", () => {
    expect(readFileSync(join(__dirname, "tokens.css"), "utf8")).toMatch(/:root \{\s*color-scheme: dark;/);
  });

  it.each(DARK_PAIRS)("dark: %s on %s reaches %s:1", (fg, bg, min) => {
    const dark = readDarkTokens();
    expect(contrast(resolve(dark, fg), resolve(dark, bg))).toBeGreaterThanOrEqual(min);
  });

  it("measures contrast the WCAG way", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});
