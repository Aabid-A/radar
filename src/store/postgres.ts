import pg from "pg";
import type { Db } from "./types";

export const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

/** The user name a connection string logs in with, or "" when it has none. */
function userName(url: string): string {
  let raw = "";
  try {
    const { username, searchParams } = new URL(url);
    raw = searchParams.get("user") ?? username;
    return searchParams.has("user") ? raw : decodeURIComponent(raw);
  } catch {
    return raw; // a stray "%" can't be decoded, and Postgres gets it as it is
  }
}

/**
 * Errors end up in logs, so none may show the login. Gives a function that makes an error safe to print:
 * - a rejected login, or an address that can't be read or reached, gets a message of our own. The host is left out because
 *   an unescaped character in a password can make part of it look like the host;
 * - any other error keeps its message and code, without the user name (Postgres: "too many connections for role ...").
 */
function withoutLogin(connectionString: string): (e: unknown) => Error {
  const user = userName(connectionString);
  const named = user ? new RegExp(`(?<!\\w)${user.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")}(?!\\w)`, "g") : undefined;
  return (e) => {
    const { code, syscall, message } = (e ?? {}) as { code?: unknown; syscall?: unknown; message?: unknown };
    if (typeof code === "string") {
      if (/^28...$/.test(code)) return new Error(`Postgres rejected the login (${code}): check the user name and password in DATABASE_URL`);
      if (code === "ERR_INVALID_URL" || syscall || e instanceof AggregateError)
        return new Error(`Could not reach the database in DATABASE_URL (${code}). If its password has special characters, percent-encode them`);
    }
    const text = typeof message === "string" && message ? message : "the database query failed";
    return Object.assign(new Error(named ? text.replace(named, "<user>") : text), code === undefined ? {} : { code });
  };
}

export function openPostgres(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString });
  // The server may close an idle connection. The pool has dropped it by now and the next query opens another, so there is
  // nothing to do; without a listener Node would end the process and print the connection, login included.
  pool.on("error", () => {});
  const clean = withoutLogin(connectionString);
  const query = async (sql: string, params: unknown[]) => {
    try {
      return await pool.query(numbered(sql), params);
    } catch (e) {
      throw clean(e);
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
