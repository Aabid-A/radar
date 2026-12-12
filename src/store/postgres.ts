import pg from "pg";
import type { Db } from "./types";

export const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

/**
 * True when the user name or password holds an unescaped `/`, `?` or `#`: the address then ends early, so part of
 * the login is read as the host, and connection errors would name it.
 */
export function isMisreadUrl(url: string): boolean {
  try {
    const { pathname, search, hash } = new URL(url);
    return `${pathname}${search}${hash}`.includes("@");
  } catch {
    return false;
  }
}

/** Postgres's own message for a rejected login (error class 28) names the user, and errors end up in logs. */
const withoutLogin = (e: unknown): unknown => {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^28...$/.test(code) ? new Error(`Postgres rejected the login (${code}): check the user name and password in DATABASE_URL`) : e;
};

export function openPostgres(connectionString: string): Db {
  if (isMisreadUrl(connectionString)) throw new Error("DATABASE_URL can't be read: percent-encode /, ?, # and @ in its user name, password and options");
  const pool = new pg.Pool({ connectionString });
  const query = async (sql: string, params: unknown[]) => {
    try {
      return await pool.query(numbered(sql), params);
    } catch (e) {
      throw withoutLogin(e);
    }
  };
  return {
    async query(sql, params = []) {
      return (await query(sql, params)).rows as Record<string, unknown>[];
    },
    async run(sql, params = []) {
      return (await query(sql, params)).rowCount ?? 0;
    },
    async close() {
      await pool.end();
    },
  };
}
