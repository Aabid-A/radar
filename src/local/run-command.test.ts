import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runInBackground } from "./run-command";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "radar-command-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const sh = (script: string, options: Partial<Parameters<typeof runInBackground>[2]> = {}) =>
  runInBackground("sh", ["-c", script], { name: "the script", stopOnExit: true, timeoutMs: 20_000, cwd: dir, ...options });
const running = (pid: string) => {
  try {
    execFileSync("ps", ["-p", pid.trim()]);
    return true;
  } catch {
    return false;
  }
};

describe("runInBackground", () => {
  it("gives the output and finishes when the command does", async () => {
    let out = "";
    await sh("echo one; echo two >&2; echo $X", { env: { ...process.env, X: "three" }, onOutput: (c) => (out += c) });
    expect(out.split("\n").sort().join(" ").trim()).toBe("one three two");
  });

  it("fails by name when the command fails or doesn't exist", async () => {
    await expect(sh("exit 3")).rejects.toThrow("the script failed");
    await expect(runInBackground("no-such-command", [], { name: "x", stopOnExit: true, timeoutMs: 1000 })).rejects.toThrow("ENOENT");
  });

  it("stops a command that takes too long, with the helpers it started, and says so", async () => {
    await expect(sh("sleep 30 & echo $! > helper; wait", { timeoutMs: 300 })).rejects.toThrow("the script took too long and was stopped");
    await vi.waitUntil(() => !running(readFileSync(join(dir, "helper"), "utf8")));
  });

  it("forces a command that ignores being asked", { timeout: 15_000 }, async () => {
    await expect(sh("trap '' TERM; sleep 30 & wait; sleep 30", { timeoutMs: 300 })).rejects.toThrow("took too long");
  });

  it.each([
    [true, "stops the command"],
    [false, "leaves the command to finish"],
  ])("when this process exits with stopOnExit %s, it %s", async (stopOnExit) => {
    const file = pathToFileURL(join(import.meta.dirname, "run-command.ts")).href;
    const script = `import(${JSON.stringify(file)}).then(({ runInBackground }) => {
      runInBackground("sh", ["-c", "echo $$ > pid; sleep 1; touch finished"], { name: "x", stopOnExit: ${stopOnExit}, timeoutMs: 9999 }).catch(() => {});
      setInterval(() => { if (require("node:fs").existsSync("pid")) process.exit(0); }, 20);
    })`;
    const parent = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "-e", script], { cwd: dir });
    await new Promise((done) => parent.once("exit", done));
    await vi.waitUntil(() => !running(readFileSync(join(dir, "pid"), "utf8")), 5_000);
    expect(existsSync(join(dir, "finished"))).toBe(!stopOnExit);
  }, 15_000);
});
