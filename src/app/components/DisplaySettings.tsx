"use client";

import { useState, useSyncExternalStore } from "react";
import { optionAttributes, parseOptions, STORAGE_KEY, type DisplayOptions } from "./display-options";

export const CHANGE_EVENT = "radar-display-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function DisplaySettings() {
  // Server render and hydration see the defaults; the client then reads storage.
  const stored = useSyncExternalStore(subscribe, () => localStorage.getItem(STORAGE_KEY), () => null);
  const [override, setOverride] = useState<DisplayOptions | null>(null);
  const options = override ?? parseOptions(stored);
  const setOptions = setOverride;

  function update(patch: Partial<DisplayOptions>) {
    const next = { ...options, ...patch };
    setOptions(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage blocked: the choice still applies for this visit
    }
    for (const [k, v] of Object.entries(optionAttributes(next))) document.documentElement.setAttribute(k, v);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  return (
    <details className="display-options">
      <summary>Display options</summary>
      <fieldset>
        <legend className="label">Display options</legend>
        <label>
          Theme
          <select value={options.theme} onChange={(e) => update({ theme: parseOptions(JSON.stringify({ theme: e.target.value })).theme })}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label>
          Density
          <select value={options.density} onChange={(e) => update({ density: e.target.value === "compact" ? "compact" : "comfortable" })}>
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={options.authors} onChange={(e) => update({ authors: e.target.checked })} />
          Show authors
        </label>
        <label>
          <input type="checkbox" checked={options.reasons} onChange={(e) => update({ reasons: e.target.checked })} />
          Expand reasons by default
        </label>
      </fieldset>
    </details>
  );
}
