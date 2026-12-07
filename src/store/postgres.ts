import pg from "pg";
import type { Db } from "./types";

export const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

export function openPostgres(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString });
  return {
    async query(sql, params = []) {
      return (await pool.query(numbered(sql), params)).rows as Record<string, unknown>[];
    },
    async run(sql, params = []) {
      return (await pool.query(numbered(sql), params)).rowCount ?? 0;
    },
    async close() {
      await pool.end();
    },
  };
}
