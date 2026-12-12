import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { latestRuns } from "@/local/update-runs";

// Runs the real `npm run update` and `npm run autopilot` scripts in a temporary folder, against a database that accepts the connection and never answers.
let dir: string;
let server: Server;
let connected: Promise<void>;
const sockets: Socket[] = [];
let child: ChildProcess | undefined;

// Without git's own variables: a git hook sets GIT_DIR, which would point these runs at the real repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))) as NodeJS.ProcessEnv;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env, stdio: "ignore" });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "radar-update-"));
  // The autopilot reads the git state. On a branch other than main it skips the pull, so nothing here uses the network.
  git("init", "-b", "test-branch");
  git("commit", "--allow-empty", "--no-verify", "-m", "start");
  // A stand-in for the Mac's notification command, so a failed run in a test shows nothing on screen. In .git, to keep the folder clean.
  mkdirSync(join(dir, ".git", "bin"));
  writeFileSync(join(dir, ".git", "bin", "osascript"), "#!/bin/sh\n", { mode: 0o755 });
  server = createServer();
  connected = new Promise((done) =>
    server.on("connection", (s) => {
      s.on("error", () => {}); // the killed run resets its connection
      sockets.push(s);
      done();
    }),
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterEach(async () => {
  try {
    if (child?.pid) process.kill(-child.pid, "SIGKILL"); // only still running when a test failed
  } catch {
    // Already gone.
  }
  sockets.splice(0).forEach((s) => s.destroy());
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

/** Start a script as npm does (through the tsx command), without waiting for it. */
function start(script: string, databaseUrl: string) {
  const run = spawn(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", resolve("tsconfig.json"), resolve("src/jobs", script)], {
    cwd: dir,
    detached: true, // its own process group, so a test can signal all of it
    env: {
      ...env,
      PATH: `${join(dir, ".git", "bin")}:${env.PATH}`,
      DATABASE_URL: databaseUrl,
      RADAR_MODE: "personal",
      RADAR_MODEL_PROVIDER: "gemini",
      GEMINI_API_KEY: "fake",
    },
  });
  let output = "";
  run.stdout.on("data", (d) => (output += d));
  run.stderr.on("data", (d) => (output += d));
  const closed = new Promise<number | null>((done) => run.once("close", done));
  child = run;
  void closed.then(() => (child = undefined));
  return { run, closed, output: () => output };
}

const port = () => (server.address() as AddressInfo).port;

/** Stop a script once it waits on the server. Only the tsx command gets the signal, except for a closed terminal (SIGHUP), which reaches every process. */
async function interruptedRun(script: string, signal: NodeJS.Signals) {
  const { run, closed, output } = start(script, `postgres://radar:s3cret@127.0.0.1:${port()}/radar`);
  await Promise.race([connected, closed.then(() => Promise.reject(new Error(`the run ended early: ${output()}`)))]);
  if (signal === "SIGHUP") process.kill(-run.pid!, signal);
  else run.kill(signal);
  return { code: await closed, output: output() };
}

const savedFiles = () => {
  const data = join(dir, "data");
  const logs = join(data, "logs");
  return [join(data, "update-runs.json"), ...readdirSync(logs).map((f) => join(logs, f))].map((f) => readFileSync(f, "utf8")).join("");
};

describe.each(["run-update.ts", "run-autopilot.ts"])("%s", (script) => {
  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", null], // tsx itself dies of the hangup, so there is no exit code to see
  ] as const)("records a run stopped by %s as failed and releases the lock", async (signal, exitCode) => {
    const { code } = await interruptedRun(script, signal);
    expect(latestRuns(5, join(dir, "data"))).toEqual([
      expect.objectContaining({ outcome: "failed", waiting: 0, failed: { step: "Update", reason: "interrupted" } }),
    ]);
    expect(existsSync(join(dir, "data", "update.lock"))).toBe(false);
    expect(code).toBe(exitCode);
  }, 20_000);

  it("keeps the database password out of the terminal and the log", async () => {
    const { output } = await interruptedRun(script, "SIGTERM");
    const saved = savedFiles();
    expect(saved).toContain("Updating postgres://127.0.0.1:");
    expect(saved + output).not.toContain("s3cret");
  }, 20_000);

  it("names no part of a password that makes the database address unreadable", async () => {
    const { closed, output } = start(script, `postgres://radaruser:123/s3cret@127.0.0.1:${port()}/radar`);
    expect(await closed).toBe(1);
    expect(output() + savedFiles()).toContain("percent-encode");
    expect(output() + savedFiles()).not.toMatch(/s3cret|radaruser/);
  }, 20_000);
});

describe("run-autopilot.ts during the pull", () => {
  it.each([
    ["SIGTERM to the command", false],
    ["Ctrl+C in the terminal", true],
  ])("records a run stopped during the merge by %s, and lets the merge finish", async (_, wholeGroup) => {
    git("branch", "-m", "main");
    const origin = join(dir, ".git", "origin.git");
    const other = join(dir, ".git", "other");
    git("clone", "--bare", ".", origin);
    git("clone", origin, other);
    writeFileSync(join(other, "a.slow"), "new\n");
    git("-C", other, "add", "a.slow");
    git("-C", other, "commit", "--no-verify", "-m", "newer");
    git("-C", other, "push", "origin", "main");
    git("remote", "add", "origin", origin);
    // A slow checkout: git runs this filter while it writes the new file.
    writeFileSync(join(dir, ".git", "info", "attributes"), "*.slow filter=slow\n");
    writeFileSync(join(dir, ".git", "info", "exclude"), "data/\n");
    git("config", "filter.slow.smudge", `touch '${join(dir, ".git", "merging")}'; sleep 1; cat`);
    const { run, closed, output } = start("run-autopilot.ts", `postgres://radar:s3cret@127.0.0.1:${port()}/radar`);
    await vi.waitUntil(() => existsSync(join(dir, ".git", "merging")) || run.exitCode !== null, 15_000);
    if (wholeGroup) process.kill(-run.pid!, "SIGINT");
    else run.kill("SIGTERM");
    expect(await closed, output()).toBe(wholeGroup ? 130 : 143);
    expect(latestRuns(5, join(dir, "data"))).toEqual([expect.objectContaining({ outcome: "failed", failed: { step: "Update", reason: "interrupted" } })]);
    expect(existsSync(join(dir, "data", "update.lock"))).toBe(false);
    const ask = (...args: string[]) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
    await vi.waitUntil(() => ask("rev-parse", "HEAD") === ask("rev-parse", "origin/main"), 5_000);
    await vi.waitUntil(() => ask("status", "--porcelain") === "", 5_000);
  }, 25_000);

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)("records a run stopped by %s and releases the lock", async (signal, exitCode) => {
    git("branch", "-m", "main");
    git("remote", "add", "origin", `http://127.0.0.1:${port()}/never-answers`);
    const { code } = await interruptedRun("run-autopilot.ts", signal);
    expect(latestRuns(5, join(dir, "data"))).toEqual([expect.objectContaining({ outcome: "failed", failed: { step: "Update", reason: "interrupted" } })]);
    expect(existsSync(join(dir, "data", "update.lock"))).toBe(false);
    expect(code).toBe(exitCode);
    // Neither git nor its helper (git-remote-http) is left running.
    await vi.waitUntil(() => !execFileSync("ps", ["-axo", "command"], { encoding: "utf8" }).includes(`127.0.0.1:${port()}/never-answers`), 5_000);
  }, 20_000);
});
