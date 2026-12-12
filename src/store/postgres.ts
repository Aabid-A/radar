import pg from "pg";
import type { Db } from "./types";

export const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

/**
 * True when the user name or password holds an unescaped `/`, `?` or `#`: the address then ends early, so part of
 * the login is read as the host, and connection errors would name it. An `@` inside an option's value is fine.
 */
export function isMisreadUrl(url: string): boolean {
  try {
    const { username, pathname, search, hash } = new URL(url);
    const [beforeAt = "", ...afterAt] = search.split("@");
    const inOptions = afterAt.length > 0 && (!username || !beforeAt.includes("="));
    return inOptions || `${pathname}${hash}`.includes("@");
  } catch {
    return false;
  }
}

/** The user name a connection string logs in with, or "" when it has none. */
function userName(url: string): string {
  try {
    const { username, searchParams } = new URL(url);
    return searchParams.get("user") ?? decodeURIComponent(username);
  } catch {
    return "";
  }
}

/**
 * Errors end up in logs, and many Postgres errors name the user ("too many connections for role ..."). Gives a function
 * that takes the user name out of an error. The changed error keeps only the message and code: the rest can name the user too.
 */
function withoutLogin(connectionString: string): (e: unknown) => unknown {
  const user = userName(connectionString);
  const named = user ? new RegExp(`(?<!\\w)${user.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")}(?!\\w)`, "g") : undefined;
  return (e) => {
    if (!(e instanceof Error)) return e;
    const { code } = e as { code?: unknown };
    if (typeof code === "string" && /^28...$/.test(code)) return new Error(`Postgres rejected the login (${code}): check the user name and password in DATABASE_URL`);
    if (!named || `${e.message}\n${Object.values(e).join("\n")}`.search(named) < 0) return e;
    return Object.assign(new Error(e.message.replace(named, "<user>")), { code });
  };
}

export function openPostgres(connectionString: string): Db {
  if (isMisreadUrl(connectionString)) throw new Error("DATABASE_URL can't be read: percent-encode /, ?, # and @ in its user name and password");
  const pool = new pg.Pool({ connectionString });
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
