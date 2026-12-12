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

  it("shows no part of a Postgres address", () => {
    for (const url of ["postgres://radar:s3cret@db.example:5432/radar?sslmode=require", "postgres://radar:pw@s3cret?x=1@db.example/radar", "radar:s3cret@db.example"])
      expect(databaseLabel(url)).toBe("the database in DATABASE_URL");
  });
});
