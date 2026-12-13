import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { MISSING_CREDENTIAL, ModelSetupError, modelProvider } from "@/judge/model";

/** Where a laptop Radar keeps its database unless DATABASE_URL says otherwise. */
export const LOCAL_DATABASE_URL = "sqlite:data/radar.db";

/** The database to name in output and logs. No part of a Postgres address is shown: it holds the login, and an unescaped password can pass for any part. */
export const databaseLabel = (url: string): string => (url.startsWith("sqlite:") ? url : "the database in DATABASE_URL");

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

/**
 * Throws a ModelSetupError saying how to add one when the chosen provider is Gemini and GEMINI_API_KEY is missing. A
 * Claude credential may be an `ant auth login` profile, which only the SDK can find: a missing one shows up on the first
 * call. Throws modelProvider's error for an unknown RADAR_MODEL_PROVIDER.
 */
export function assertModelKey(env: Record<string, string | undefined> = process.env): void {
  if (modelProvider(env) === "gemini" && !env.GEMINI_API_KEY) throw new ModelSetupError(MISSING_CREDENTIAL.gemini);
}
