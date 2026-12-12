import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The page background, read from the design tokens (`--bg`, dark half) so the
 * manifest and the browser chrome match the page without a second hex value.
 */
export function themeColor(): string {
  const css = readFileSync(join(process.cwd(), "src/app/tokens.css"), "utf8");
  const bg = /--bg:\s*light-dark\(\s*[^,]+,\s*(#[0-9a-fA-F]{3,8})\s*\)/.exec(css)?.[1];
  if (!bg) throw new Error("tokens.css has no dark --bg colour");
  return bg;
}
