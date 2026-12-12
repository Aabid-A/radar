import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { runInBackground } from "./run-command";
import { pidAlive, takeUpdateLock } from "./update-lock";

/** Where the laptop's site builds live (git-ignored), next to the code they were built from. */
export const SITE_DIR = ".radar";
const buildDir = (n: number) => join(SITE_DIR, `build-${n}`);
const isBuildDir = (dir: unknown): dir is string => typeof dir === "string" && /^\.radar\/build-\d+$/.test(dir);

/** A finished build: its folder, and the code version it was built from. */
export type SiteBuild = { dir: string; version: string };

const readJson = (file: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** Written to a temporary file and renamed, so a reader never sees half a file. */
function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

/** The build the site should serve: the newest that succeeded, or undefined before the first. */
export function liveBuild(root = "."): SiteBuild | undefined {
  const { dir, version } = readJson(join(root, SITE_DIR, "live.json")) ?? {};
  if (typeof version !== "string" || !isBuildDir(dir)) return undefined;
  return existsSync(join(root, dir, "BUILD_ID")) ? { dir, version } : undefined;
}

const servingDir = (root: string) => join(root, SITE_DIR, "serving");

/**
 * Note which build this process serves, so that later builds leave its folder alone. One file per process, as more than one
 * site may run. The autopilot's site is also noted by itself, so a run can tell when it serves an older build.
 */
export function noteServing(dir: string, { root = ".", pid = process.pid, agent = false } = {}): void {
  mkdirSync(servingDir(root), { recursive: true });
  writeJson(join(servingDir(root), `${pid}.json`), { dir });
  if (agent) writeJson(join(root, SITE_DIR, "agent.json"), { dir });
}

/** Whether the autopilot's site last started on the live build. */
export const agentServesLive = (root = "."): boolean => readJson(join(root, SITE_DIR, "agent.json"))?.dir === liveBuild(root)?.dir;

/** The folders that running sites serve. Forgets the sites that have stopped. */
function servedDirs(root: string): string[] {
  if (!existsSync(servingDir(root))) return [];
  const dirs: string[] = [];
  for (const name of readdirSync(servingDir(root)).filter((f) => /^\d+\.json$/.test(f))) {
    const file = join(servingDir(root), name);
    const dir = readJson(file)?.dir;
    if (pidAlive(Number.parseInt(name, 10)) && typeof dir === "string") dirs.push(dir);
    else rmSync(file, { force: true });
  }
  return dirs;
}

/**
 * What a build would be made from: the commit, the contents of edited and new files, and the mode (a few pages are fixed
 * at build time). Empty outside a git checkout, which always builds.
 */
export function codeVersion(mode = process.env.RADAR_MODE): string {
  try {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const hash = createHash("sha256").update(`${git("rev-parse", "HEAD")}\n${mode}\n`);
    for (const file of git("ls-files", "--modified", "--others", "--exclude-standard").split("\n").filter(Boolean).sort()) {
      hash.update(`${file}\n`);
      if (existsSync(file)) hash.update(readFileSync(file));
    }
    return hash.digest("hex");
  } catch {
    return "";
  }
}

type Locked = Record<string, { version?: string; optional?: boolean; devOptional?: boolean } | undefined>;

/** Whether node_modules holds what package-lock.json asks for, going by the list npm keeps in node_modules. */
export function packagesCurrent(root = "."): boolean {
  const packages = (file: string) => readJson(join(root, file))?.packages as Locked | undefined;
  const wanted = packages("package-lock.json");
  const installed = packages("node_modules/.package-lock.json");
  if (!wanted) return true; // nothing to install from
  if (!installed) return false;
  return (
    Object.keys(installed).every((name) => name in wanted) &&
    Object.entries(wanted).every(([name, p]) => {
      const found = installed[name];
      // "" is this repository itself. An optional package may be left out: it is for another kind of computer.
      return name === "" || (found ? found.version === p?.version : Boolean(p?.optional || p?.devOptional));
    })
  );
}

const STEP_LIMIT_MS = 10 * 60_000;
/** Longer than the two steps of a build can take, so a lock held beyond this isn't a build. */
const LOCK_LIMIT_MS = 2.5 * STEP_LIMIT_MS;

/** The slow commands of a build. Tests pass stand-ins. */
export type BuildTools = { install: (dir: string) => Promise<void>; build: (dir: string) => Promise<void> };

const toOutput = (chunk: Buffer) => void process.stdout.write(chunk);
const realTools: BuildTools = {
  install: (dir) => runInBackground("npm", ["ci", "--no-audit", "--no-fund"], { name: "npm ci", cwd: dir, stopOnExit: true, timeoutMs: STEP_LIMIT_MS, onOutput: toOutput }),
  build: (dir) =>
    runInBackground(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
      name: "next build",
      env: { ...process.env, RADAR_BUILD_DIR: dir },
      stopOnExit: true,
      timeoutMs: STEP_LIMIT_MS,
      onOutput: toOutput,
    }),
};

/**
 * Put the packages package-lock.json asks for in node_modules. They are installed in a folder of their own first, so a
 * failed install changes nothing. Gives a function that puts the old ones back.
 */
async function swapPackages(install: BuildTools["install"], root: string): Promise<() => void> {
  const fresh = join(root, SITE_DIR, "packages");
  const old = join(root, SITE_DIR, "old-packages");
  const inUse = join(root, "node_modules");
  for (const dir of [fresh, old]) rmSync(dir, { recursive: true, force: true });
  mkdirSync(fresh, { recursive: true });
  for (const file of ["package.json", "package-lock.json", ".npmrc"]) if (existsSync(join(root, file))) copyFileSync(join(root, file), join(fresh, file));
  await install(fresh);
  const installed = join(fresh, "node_modules");
  if (!existsSync(installed)) throw new Error("npm installed no packages");
  if (existsSync(inUse)) renameSync(inUse, old);
  renameSync(installed, inUse);
  return () => {
    if (!existsSync(old)) return;
    renameSync(inUse, installed);
    renameSync(old, inUse);
  };
}

/** Build into a folder nobody uses, and make it the live build only when that succeeded. */
async function build(version: string, tools: BuildTools, root: string, serving: (dir: string) => void): Promise<SiteBuild> {
  // Beside the repository's tsconfig.json, which it extends: see next.config.ts.
  writeJson(join(root, SITE_DIR, "tsconfig.json"), {
    extends: "../tsconfig.json",
    include: ["../next-env.d.ts", "../*.ts", "../src/**/*.ts", "../src/**/*.tsx"],
    exclude: ["../node_modules"],
  });
  const taken = [liveBuild(root)?.dir, ...servedDirs(root)];
  let n = 1;
  while (taken.includes(buildDir(n))) n++;
  const dir = buildDir(n);
  const putBack = packagesCurrent(root) ? undefined : await swapPackages(tools.install, root);
  if (putBack) process.once("exit", putBack); // a stop during the build
  try {
    await tools.build(dir);
    if (!existsSync(join(root, dir, "BUILD_ID"))) throw new Error("the build left no site");
  } catch (e) {
    putBack?.();
    throw e;
  } finally {
    if (putBack) process.off("exit", putBack);
  }
  serving(dir); // first, so nobody sees a live build that its site hasn't noted yet
  writeJson(join(root, SITE_DIR, "live.json"), { dir, version });
  for (const left of ["packages", "old-packages"]) rmSync(join(root, SITE_DIR, left), { recursive: true, force: true });
  return { dir, version };
}

/** `live` is the build to serve afterwards: after a failed build, the last one that worked, if there is one. */
export type RefreshResult = { status: "ok" | "skipped" | "failed"; live?: SiteBuild };

/**
 * Bring the live build up to date with the code. Does nothing when the code hasn't changed since it was built. One build
 * runs at a time: the site starting and an autopilot run ending may both want one. A site about to start passes `serving`,
 * which is told the folder while no other build can take it.
 */
export async function refreshSite({
  tools = realTools,
  root = ".",
  version = codeVersion,
  lockLimitMs = LOCK_LIMIT_MS,
  serving = (() => {}) as (dir: string) => void,
  log = console.log as (line: string) => void,
} = {}): Promise<RefreshResult> {
  const siteDir = join(root, SITE_DIR);
  let lock = takeUpdateLock(siteDir);
  if (!lock.taken) log("Another build is running. Waiting for it...");
  for (const since = Date.now(); !lock.taken; lock = takeUpdateLock(siteDir)) {
    if (Date.now() - since >= lockLimitMs) {
      log(`The build failed: another one seems stuck (process ${lock.holder.pid ?? "unknown"}).`);
      return { status: "failed", live: liveBuild(root) };
    }
    await wait(500);
  }
  try {
    const code = version();
    const live = liveBuild(root);
    if (code && live?.version === code) {
      serving(live.dir);
      return { status: "skipped", live };
    }
    log("Building the site (only after the code changes; about a minute)...");
    try {
      return { status: "ok", live: await build(code, tools, root, serving) };
    } catch (e) {
      log(`The build failed: ${e instanceof Error ? e.message : "unknown error"}.`);
      if (live) serving(live.dir);
      return { status: "failed", live };
    }
  } finally {
    lock.release();
  }
}
