import { inspect } from "node:util";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPostgres } from "./postgres";

afterEach(() => vi.restoreAllMocks());

const failingWith = (code: string, message: string) =>
  vi.spyOn(pg.Pool.prototype, "query").mockImplementation((() => Promise.reject(Object.assign(new Error(message), { code }))) as never);

describe("openPostgres", () => {
  it("doesn't pass on a rejected login's message, which names the user", async () => {
    failingWith("28P01", 'password authentication failed for user "radaruser"');
    const db = openPostgres("postgres://radaruser:s3cret@db.example/radar");
    for (const call of [db.query("SELECT 1"), db.run("SELECT 1")]) {
      const e = await call.catch((e: unknown) => e);
      expect(e).toEqual(new Error("Postgres rejected the login (28P01): check the user name and password in DATABASE_URL"));
      expect((e as Error).cause).toBeUndefined();
    }
  });

  it.each([
    ["53300", 'too many connections for role "radaruser"', 'too many connections for role "<user>"'],
    ["3D000", 'database "radaruser" does not exist', 'database "<user>" does not exist'],
    ["08P01", "no such user: radaruser", "no such user: <user>"],
  ])("takes the user name out of a %s error", async (code, message, shown) => {
    failingWith(code, message);
    const e = await openPostgres("postgres://radaruser:s3cret@db.example").query("SELECT 1").catch((e: unknown) => e);
    expect(e).toMatchObject({ message: shown, code });
    expect(inspect(e)).not.toContain("radaruser");
  });

  it("takes out a user name with special characters, but not the same letters inside a word", async () => {
    failingWith("53300", 'role "ra.d+r" and "ra.d+rs"');
    await expect(openPostgres("postgres://ra.d%2Br:s3cret@db.example/radar").query("SELECT 1")).rejects.toThrow('role "<user>" and "ra.d+rs"');
  });

  it("accepts ordinary hosted addresses, also with an @ in an option", () => {
    for (const rest of ["?sslmode=require&channel_binding=require", "?application_name=me@laptop", ""])
      expect(() => openPostgres(`postgres://radaruser:s3cret@ep-x-pooler.eu.example:5432/radar${rest}`)).not.toThrow();
  });

  it("takes out a user name whose percent sign isn't encoded", async () => {
    failingWith("53300", 'too many connections for role "radar%user"');
    await expect(openPostgres("postgres://radar%user:s3cret@db.example/radar").query("SELECT 1")).rejects.toThrow('role "<user>"');
  });

  it("survives a dropped idle connection: unhandled, it ends the process and prints the login", async () => {
    const query = vi.spyOn(pg.Pool.prototype, "query").mockImplementation((() => Promise.resolve({ rows: [{ n: 1 }] })) as never);
    const db = openPostgres("postgres://radaruser:s3cret@db.example/radar");
    await db.query("SELECT 1");
    const pool = query.mock.contexts[0] as pg.Pool;
    expect(() => pool.emit("error", new Error("terminating connection due to administrator command"), {} as pg.PoolClient)).not.toThrow();
    expect(await db.query("SELECT 1")).toEqual([{ n: 1 }]);
  });

  it("passes on other errors", async () => {
    failingWith("42P01", 'relation "papers" does not exist');
    await expect(openPostgres("postgres://db.example/radar").query("SELECT 1")).rejects.toThrow('relation "papers" does not exist');
  });

  it("doesn't name the host it can't reach, which may be part of an unescaped password", async () => {
    for (const login of ["radaruser:123/s3cret", "radaruser:pw@s3cret?x=1", "radaruser:12#s3cret", "radaruser:s3/cret", "radaruser:pw@s3cret/x?y=1"]) {
      const db = openPostgres(`postgres://${login}@db.invalid/radar`);
      const e = await db.query("SELECT 1").catch((e: unknown) => e);
      await db.close();
      expect((e as Error).message).toMatch(/^Could not reach the database in DATABASE_URL \(\w+\)/);
      expect(inspect(e)).not.toMatch(/s3cret|s3|radaruser/);
    }
  });
});
