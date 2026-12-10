import { afterEach, describe, expect, it, vi } from "vitest";
import { readStored, writeStored } from "./browser-storage";

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("browser storage", () => {
  it("reads back what it writes, and removes on null", () => {
    vi.stubGlobal("window", { localStorage: fakeStorage() });
    expect(writeStored("k", "v")).toBe(true);
    expect(readStored("k")).toBe("v");
    writeStored("k", null);
    expect(readStored("k")).toBeNull();
  });

  it("reads as empty and ignores writes when storage is blocked", () => {
    const blocked = {
      get localStorage(): Storage {
        throw new DOMException("denied", "SecurityError");
      },
    };
    vi.stubGlobal("window", blocked);
    expect(readStored("k")).toBeNull();
    expect(writeStored("k", "v")).toBe(false);
    expect(writeStored("k", null)).toBe(false);
  });
});
