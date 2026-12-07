import { describe, expect, it } from "vitest";
import { createStore, openStoreFromEnv } from ".";

describe("store", () => {
  it("migrates idempotently", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.migrate();
    expect(await store.listPapers()).toEqual([]);
  });

  it("rejects an unknown DATABASE_URL", () => {
    expect(() => openStoreFromEnv("mysql://x")).toThrow("DATABASE_URL");
  });

  it("translates ? placeholders for Postgres", async () => {
    const { numbered } = await import("./postgres");
    expect(numbered("INSERT INTO t VALUES (?, ?)")).toBe("INSERT INTO t VALUES ($1, $2)");
  });
});
