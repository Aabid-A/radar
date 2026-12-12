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

  it("passes on other errors", async () => {
    failingWith("42P01", 'relation "papers" does not exist');
    await expect(openPostgres("postgres://db.example/radar").query("SELECT 1")).rejects.toThrow('relation "papers" does not exist');
  });

  it("refuses an address whose password needs percent-encoding, without repeating it", () => {
    expect(() => openPostgres("postgres://radaruser:123/s3cret@db.example/radar")).toThrow(/^DATABASE_URL can't be read: percent-encode/);
    expect(() => openPostgres("postgres://radaruser:123%2Fs3cret@db.example/radar?sslmode=require")).not.toThrow();
  });
});
