import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isPersonal } from "@/config/mode";
import { loadLocalEnv } from "@/local/env";
import { agentLogsDir, findNodeAndNpm, scheduleOff, scheduleOn, scheduleStatus, type ScheduleSystem } from "@/local/schedule";
import { latestRuns } from "@/local/update-runs";

// `npm run schedule`: turn the autopilot on. `-- off` turns it off, `-- status` shows how it is doing.
loadLocalEnv();
const port = process.env.PORT || "3000";

const system = (): ScheduleSystem => ({
  setup: { repo: process.cwd(), home: homedir(), ...findNodeAndNpm(), port },
  uid: process.getuid!(),
  launchctl: (...args) => {
    const r = spawnSync("/bin/launchctl", args, { encoding: "utf8" });
    return { code: r.status ?? 1, output: (r.stderr || r.error?.message || "").trim() };
  },
  readFile: (file) => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  },
  writeFile: (file, content) => {
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(agentLogsDir(homedir()), { recursive: true });
    writeFileSync(file, content);
  },
  removeFile: (file) => rmSync(file, { force: true }),
  siteAnswers: async () => {
    try {
      return (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(5_000) })).ok;
    } catch {
      return false;
    }
  },
  wait: async (ms) => void (await wait(ms)),
  log: console.log,
});

async function main(verb = "on"): Promise<void> {
  if (!["on", "off", "status"].includes(verb)) throw new Error("Use `npm run schedule`, `npm run schedule -- off` or `npm run schedule -- status`.");
  if (process.platform !== "darwin") throw new Error("The autopilot uses launchd, so it only runs on a Mac.");
  // Turning it off always works, so switching to hosted mode can't leave the agents behind.
  if (verb !== "off" && !isPersonal()) throw new Error("The autopilot runs on your own laptop only (personal mode); it won't run in hosted mode.");
  if (verb === "off") await scheduleOff(system());
  else if (verb === "status") await scheduleStatus(system(), latestRuns()[0]);
  else await scheduleOn(system());
}

try {
  await main(process.argv[2]);
} catch (e) {
  console.error(e instanceof Error ? e.message : "unknown error");
  process.exitCode = 1;
}
