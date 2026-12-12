import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPersonal } from "@/config/mode";
import { databaseLabel, LOCAL_DATABASE_URL, loadLocalEnv } from "./env";

describe("loadLocalEnv", () => {
  it("defaults to data/radar.db and personal mode", () => {
    const env: Record<string, string | undefined> = {};
    expect(loadLocalEnv(env, "/nonexistent/.env.local")).toBe(LOCAL_DATABASE_URL);
    expect(isPersonal(env)).toBe(true);
  });

  it("keeps settings already given and creates the database folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "radar-env-"));
    const env: Record<string, string | undefined> = { DATABASE_URL: `sqlite:${dir}/nested/r.db`, RADAR_MODE: "hosted" };
    loadLocalEnv(env, "/nonexistent/.env.local");
    expect(env.DATABASE_URL).toBe(`sqlite:${dir}/nested/r.db`);
    expect(isPersonal(env)).toBe(false);
    expect(existsSync(join(dir, "nested"))).toBe(true);
  });

  it("reads .env.local", () => {
    const dir = mkdtempSync(join(tmpdir(), "radar-env-"));
    const file = join(dir, ".env.local");
    writeFileSync(file, "RADAR_TEST_FROM_FILE=yes\n");
    loadLocalEnv({ DATABASE_URL: "postgres://x" }, file);
    expect(process.env.RADAR_TEST_FROM_FILE).toBe("yes");
    delete process.env.RADAR_TEST_FROM_FILE;
  });
});

describe("databaseLabel", () => {
  it("shows a SQLite file as it is", () => {
    expect(databaseLabel(LOCAL_DATABASE_URL)).toBe("sqlite:data/radar.db");
  });

  it("leaves out a Postgres URL's user name, password and query string", () => {
    expect(databaseLabel("postgres://radar:s3cret@db.example:5432/radar?password=s3cret&sslmode=require")).toBe("postgres://db.example:5432/radar");
  });

  it("shows nothing of a URL it can't read", () => {
    expect(databaseLabel("postgres://radar:s3cret@:bad:/radar")).toBe("the database in DATABASE_URL");
    for (const c of ["/", "?", "#"]) expect(databaseLabel(`postgres://radar:123${c}s3cret@db.example/radar`)).toBe("the database in DATABASE_URL");
    expect(databaseLabel("radar:s3cret@db.example/radar")).toBe("the database in DATABASE_URL");
  });
});
