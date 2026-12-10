export const STORAGE_KEY = "radar-display";
export const CHANGE_EVENT = "radar-display-change";

export type DisplayOptions = {
  theme: "system" | "light" | "dark";
  density: "comfortable" | "compact";
  authors: boolean;
  reasons: boolean;
};

export const DEFAULTS: DisplayOptions = { theme: "system", density: "comfortable", authors: true, reasons: false };

/** Reads stored JSON, keeping only valid fields; anything else falls back to the default. */
export function parseOptions(raw: string | null): DisplayOptions {
  let data: Partial<Record<keyof DisplayOptions, unknown>> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") data = parsed;
  } catch {
    // ignore corrupt storage
  }
  return {
    theme: data.theme === "light" || data.theme === "dark" ? data.theme : DEFAULTS.theme,
    density: data.density === "compact" ? "compact" : DEFAULTS.density,
    authors: typeof data.authors === "boolean" ? data.authors : DEFAULTS.authors,
    reasons: typeof data.reasons === "boolean" ? data.reasons : DEFAULTS.reasons,
  };
}

/** The attributes set on <html>; the tokens and CSS react to these. */
export function optionAttributes(o: DisplayOptions): Record<string, string> {
  return {
    "data-theme": o.theme,
    "data-density": o.density,
    "data-authors": o.authors ? "on" : "off",
    "data-reasons": o.reasons ? "open" : "closed",
  };
}
