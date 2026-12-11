import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPersonal } from "@/config/mode";
import { LOCAL_DATABASE_URL, loadLocalEnv } from "./env";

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
