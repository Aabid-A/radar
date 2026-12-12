import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { latestRuns } from "@/local/update-runs";

// Runs the real `npm run update` and `npm run autopilot` scripts in a temporary folder, against a database that accepts the connection and never answers.
let dir: string;
let server: Server;
let connected: Promise<void>;
const sockets: Socket[] = [];

// Without git's own variables: a git hook sets GIT_DIR, which would point these runs at the real repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))) as NodeJS.ProcessEnv;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "radar-update-"));
  // The autopilot reads the git state. On a branch other than main it skips the pull, so nothing here uses the network.
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, env, stdio: "ignore" });
  git("init", "-b", "test-branch");
  git("commit", "--allow-empty", "--no-verify", "-m", "start");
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
  sockets.splice(0).forEach((s) => s.destroy());
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

async function interruptedRun(script: string, signal: NodeJS.Signals) {
  const { port } = server.address() as AddressInfo;
  const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), resolve("src/jobs", script)], {
    cwd: dir,
    env: {
      ...env,
      TSX_TSCONFIG_PATH: resolve("tsconfig.json"),
      DATABASE_URL: `postgres://radar:s3cret@127.0.0.1:${port}/radar`,
      RADAR_MODE: "personal",
      RADAR_MODEL_PROVIDER: "gemini",
      GEMINI_API_KEY: "fake",
    },
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const closed = new Promise<number | null>((done) => child.once("close", done));
  await Promise.race([connected, closed.then(() => Promise.reject(new Error(`the run ended early: ${output}`)))]);
  child.kill(signal);
  return { code: await closed, output };
}

describe.each(["run-update.ts", "run-autopilot.ts"])("%s", (script) => {
  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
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
    const logs = join(dir, "data", "logs");
    const saved = readdirSync(logs).map((f) => readFileSync(join(logs, f), "utf8")).join("");
    expect(saved).toContain("Updating postgres://127.0.0.1:");
    expect(saved + output).not.toContain("s3cret");
  }, 20_000);
});
