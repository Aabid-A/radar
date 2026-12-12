import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isMisreadUrl } from "@/store/postgres";

/** Where a laptop Radar keeps its database unless DATABASE_URL says otherwise. */
export const LOCAL_DATABASE_URL = "sqlite:data/radar.db";

/** The database to name in output and logs: never the URL's user name, password or query string, which can hold secrets. */
export function databaseLabel(url: string): string {
  if (url.startsWith("sqlite:")) return url;
  try {
    const { protocol, host, pathname } = new URL(url);
    if (host && !isMisreadUrl(url)) return `${protocol}//${host}${pathname}`;
  } catch {
    // Not a URL: fall through, since it may still hold a password.
  }
  return "the database in DATABASE_URL";
}

/**
 * Settings for running Radar on your own laptop (`npm run radar`, `npm run update`): reads
 * `.env.local` if present (values already in the environment win), stores papers in
 * data/radar.db by default, and turns on personal mode. Returns the database URL in use.
 */
export function loadLocalEnv(env: Record<string, string | undefined> = process.env, envFile = ".env.local"): string {
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  env.DATABASE_URL ||= LOCAL_DATABASE_URL;
  env.RADAR_MODE ||= "personal";
  if (env.DATABASE_URL.startsWith("sqlite:")) {
    const dir = dirname(env.DATABASE_URL.slice("sqlite:".length));
    if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
  }
  return env.DATABASE_URL;
}
