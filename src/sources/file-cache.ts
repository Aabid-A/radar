import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ResponseCache } from "./polite-fetch";

/** Response cache on disk, one file per URL. */
export function createFileCache(dir: string): ResponseCache {
  const file = (key: string) => join(dir, createHash("sha256").update(key).digest("hex") + ".json");
  return {
    async get(key) {
      try {
        return JSON.parse(await readFile(file(key), "utf8")) as { body: string; storedAt: number };
      } catch {
        return undefined;
      }
    },
    async set(key, body, storedAt) {
      await mkdir(dir, { recursive: true });
      await writeFile(file(key), JSON.stringify({ body, storedAt }));
    },
  };
}
