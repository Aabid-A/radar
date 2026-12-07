import { createRequire } from "node:module";
import type { Db } from "./types";

// Loaded through require: Vite does not know the `node:sqlite` builtin.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/** `path` is a file path or ":memory:". */
export function openSqlite(path: string): Db {
  const db = new DatabaseSync(path);
  return {
    async query(sql, params = []) {
      return db.prepare(sql).all(...(params as never[])) as Record<string, unknown>[];
    },
    async run(sql, params = []) {
      return Number(db.prepare(sql).run(...(params as never[])).changes);
    },
    async close() {
      db.close();
    },
  };
}
