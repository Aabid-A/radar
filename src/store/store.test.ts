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

  it("migrates a database that has duplicate feedback rows from before migration 12", async () => {
    const { openSqlite } = await import("./sqlite");
    const { MIGRATIONS } = await import("./migrations");
    const db = openSqlite(":memory:");
    await db.run("CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY)");
    for (const m of MIGRATIONS.filter((x) => x.id < 12)) {
      for (const stmt of Array.isArray(m.sql) ? m.sql : [m.sql]) await db.run(stmt);
      await db.run("INSERT INTO schema_migrations (id) VALUES (?)", [m.id]);
    }
    const ins = "INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at) VALUES (?, ?, ?, NULL, ?)";
    await db.run(ins, ["p1", "save", "a1", "2026-01-02"]);
    await db.run(ins, ["p1", "save", "a1", "2026-01-01"]);
    await db.run(ins, ["p1", "save", "a2", "2026-01-03"]);
    await createStore(db).migrate();
    const rows = await db.query("SELECT anon_id, created_at FROM feedback ORDER BY anon_id");
    expect(rows).toEqual([
      { anon_id: "a1", created_at: "2026-01-01" },
      { anon_id: "a2", created_at: "2026-01-03" },
    ]);
  });

  it("rejects an unknown DATABASE_URL", () => {
    expect(() => openStoreFromEnv("mysql://x")).toThrow("DATABASE_URL");
  });

  it("translates ? placeholders for Postgres", async () => {
    const { numbered } = await import("./postgres");
    expect(numbered("INSERT INTO t VALUES (?, ?)")).toBe("INSERT INTO t VALUES ($1, $2)");
  });
});
