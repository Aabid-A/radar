import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, sep } from "node:path";
import { DUE_HOUR, DUE_MINUTE } from "./autopilot-plan";
import type { RunRecord } from "./update-runs";

/** The autopilot's two launchd agents (ADR 0008). The labels are fixed, so turning it on again replaces them. */
export const SITE_LABEL = "local.radar.site";
export const UPDATE_LABEL = "local.radar.update";

/** Where things are on this Mac, as absolute paths: launchd starts agents with a bare PATH and no shell settings. */
export type SchedulePaths = { repo: string; node: string; npm: string; home: string };
/** The paths, plus the port the site listens on. Kept in the site agent's file, so a changed port shows up as a changed file. */
export type ScheduleSetup = SchedulePaths & { port: string };
export type Agent = { label: string; file: string; content: string };

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const string = (s: string) => `<string>${xml(s)}</string>`;

/** The folder for what launchd itself saves. Outside the repository, so it can be read even when macOS keeps the agents out of it. */
export const agentLogsDir = (home: string) => join(home, "Library", "Logs", "Radar");

const AGENT_LOG_MAX = 1_000_000;

/** Cut each launchd log that has grown past 1 MB down to its newest tenth. launchd itself never trims them. */
export function trimAgentLogs(home: string): void {
  for (const log of ["site.log", "update.log"]) {
    const file = join(agentLogsDir(home), log);
    try {
      // Written in place: launchd keeps the file open and appends to it.
      if (statSync(file).size > AGENT_LOG_MAX) writeFileSync(file, readFileSync(file).subarray(-AGENT_LOG_MAX / 10));
    } catch {
      // No such log, or it can't be read: nothing to trim, and never a reason to stop an update.
    }
  }
}

/** The files that set up the autopilot: one agent keeps the site up, the other starts an autopilot run at 06:30 and at login. Pure. */
export function agentFiles({ repo, node, npm, home, port }: ScheduleSetup): Agent[] {
  // git, osascript and npm's own `node` are looked up here. The folder of the owner's Node comes first.
  const path = [...new Set([dirname(node), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");
  const agent = (label: string, script: string, log: string, starts: string, env = ""): Agent => ({
    label,
    file: join(home, "Library", "LaunchAgents", `${label}.plist`),
    content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Written by \`npm run schedule\` in the Radar folder. Run it again to rewrite this file. -->
<plist version="1.0">
<dict>
  <key>Label</key>
  ${string(label)}
  <key>ProgramArguments</key>
  <array>
    ${[node, npm, "run", script].map(string).join("\n    ")}
  </array>
  <key>WorkingDirectory</key>
  ${string(repo)}
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    ${string(path)}${env}
  </dict>
  <key>StandardOutPath</key>
  ${string(join(agentLogsDir(home), log))}
  <key>StandardErrorPath</key>
  ${string(join(agentLogsDir(home), log))}
  <key>RunAtLoad</key>
  <true/>
${starts}
</dict>
</plist>
`,
  });
  return [
    // Started at most once a minute, so a site that fails at once (its port is taken) doesn't keep the Mac busy.
    agent(
      SITE_LABEL,
      "radar",
      "site.log",
      "  <key>KeepAlive</key>\n  <true/>\n  <key>ThrottleInterval</key>\n  <integer>60</integer>",
      `\n    <key>PORT</key>\n    ${string(port)}`,
    ),
    agent(
      UPDATE_LABEL,
      "autopilot",
      "update.log",
      `  <key>StartCalendarInterval</key>\n  <dict>\n    <key>Hour</key>\n    <integer>${DUE_HOUR}</integer>\n    <key>Minute</key>\n    <integer>${DUE_MINUTE}</integer>\n  </dict>`,
    ),
  ];
}

const real = (file: string): string | undefined => {
  try {
    return realpathSync(file);
  } catch {
    return undefined;
  }
};

/**
 * The Node and npm the owner uses in the terminal. The name found on PATH is kept rather than what it links to: Homebrew's
 * link survives an upgrade, the versioned folder behind it doesn't. npm puts node_modules/.bin folders on PATH; those don't count.
 */
export function findNodeAndNpm(env: Record<string, string | undefined> = process.env, execPath = process.execPath): { node: string; npm: string } {
  const dirs = (env.PATH ?? "").split(delimiter).filter((d) => d.startsWith("/") && !d.split(sep).includes("node_modules"));
  const running = real(execPath);
  const node = dirs.map((d) => join(d, "node")).find((f) => real(f) !== undefined && real(f) === running) ?? execPath;
  const npm = [dirname(node), ...dirs].map((d) => join(d, "npm")).find((f) => real(f)) ?? env.npm_execpath;
  if (!npm) throw new Error("npm was not found on your PATH. Run this as `npm run schedule`.");
  return { node, npm };
}

/** What the schedule command needs from the Mac. Tests pass stand-ins, so they never call the real launchctl. */
export type ScheduleSystem = {
  setup: ScheduleSetup;
  uid: number;
  /** Run launchctl; gives its exit code and what it printed. */
  launchctl: (...args: string[]) => { code: number; output: string };
  readFile: (file: string) => string | undefined;
  writeFile: (file: string, content: string) => void;
  removeFile: (file: string) => void;
  siteAnswers: () => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
  log: (line: string) => void;
};

/** Run the Mac's real launchctl. */
export const launchctl: ScheduleSystem["launchctl"] = (...args) => {
  const r = spawnSync("/bin/launchctl", args, { encoding: "utf8" });
  return { code: r.status ?? 1, output: (r.stderr || r.error?.message || "").trim() };
};

type Launchd = Pick<ScheduleSystem, "uid" | "launchctl">;
const domain = (s: Launchd) => `gui/${s.uid}`;
const isLoaded = (s: Launchd, label: string) => s.launchctl("print", `${domain(s)}/${label}`).code === 0;

/** Restart the site agent, so it serves the live build. "off" when the autopilot doesn't run the site. */
export function restartSite(s: Launchd = { uid: process.getuid?.() ?? 0, launchctl }): "restarted" | "off" | "failed" {
  if (!isLoaded(s, SITE_LABEL)) return "off";
  return s.launchctl("kickstart", "-k", `${domain(s)}/${SITE_LABEL}`).code === 0 ? "restarted" : "failed";
}

const STOP_CHECK_MS = 250;
const STOP_LIMIT_MS = 30_000;

/** Unload an agent and wait until it is gone: launchd stops it in the background and refuses to load it again before that. */
async function unload(s: ScheduleSystem, label: string): Promise<void> {
  if (!isLoaded(s, label)) return;
  const { output } = s.launchctl("bootout", `${domain(s)}/${label}`);
  for (let waited = 0; isLoaded(s, label); waited += STOP_CHECK_MS) {
    if (waited >= STOP_LIMIT_MS) throw new Error(`${label} could not be stopped. ${output}`.trim());
    await s.wait(STOP_CHECK_MS);
  }
}

const dueTime = `${String(DUE_HOUR).padStart(2, "0")}:${DUE_MINUTE}`;

/**
 * Turn the autopilot on, or bring it up to date: writes both agent files and loads them. An agent that is already
 * loaded from the same file is left alone, so running this twice doesn't cut off an update.
 */
export async function scheduleOn(s: ScheduleSystem): Promise<void> {
  const agents = agentFiles(s.setup).filter((a) => s.readFile(a.file) !== a.content || !isLoaded(s, a.label));
  if (agents.length === 0) return s.log("The autopilot is already on.");
  for (const a of agents) await unload(s, a.label);
  if (agents.some((a) => a.label === SITE_LABEL) && (await s.siteAnswers()))
    s.log("Radar already runs in another window. Stop it with Ctrl+C there, and the autopilot's site starts within a minute.");
  for (const a of agents) {
    s.writeFile(a.file, a.content);
    const { code, output } = s.launchctl("bootstrap", domain(s), a.file);
    if (code !== 0) throw new Error(`${a.label} could not be loaded (${output || `launchctl exit code ${code}`}).`);
  }
  s.log(`The autopilot is on. The site stays up, and an update runs every morning at ${dueTime}, or at login if one was missed.${agents.some((a) => a.label === UPDATE_LABEL) ? " If one is due now, it has started." : ""}`);
  s.log("If macOS asks whether node may access your files, allow it. `npm run schedule -- status` shows how it is doing.");
}

/** Turn the autopilot off: unload both agents and remove their files. Saved papers, run records and logs stay. */
export async function scheduleOff(s: ScheduleSystem): Promise<void> {
  for (const a of agentFiles(s.setup)) {
    await unload(s, a.label);
    s.removeFile(a.file);
  }
  s.log("The autopilot is off. Start Radar by hand with `npm run radar` and `npm run update`.");
}

const dayAndTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

function lastUpdate(run: RunRecord | undefined): string {
  if (!run) return "none recorded yet";
  const why = run.failed ? `: ${run.failed.step}, ${run.failed.reason}` : run.waiting > 0 ? `: ${run.waiting === 1 ? "1 paper waits" : `${run.waiting} papers wait`} for the next update` : "";
  return `${dayAndTime(run.endedAt)}, ${run.outcome}${why}${run.log ? ` (data/logs/${run.log})` : ""}`;
}

/** Say whether each agent is loaded, how the last update ended, and whether the site answers. */
export async function scheduleStatus(s: ScheduleSystem, lastRun: RunRecord | undefined): Promise<void> {
  const state = (a: Agent) => {
    if (!isLoaded(s, a.label)) return "off";
    return s.readFile(a.file) === a.content ? "on" : "on, but set up differently: run `npm run schedule` again";
  };
  const [site, update] = agentFiles(s.setup);
  s.log(`Site agent:   ${state(site!)}`);
  s.log(`Update agent: ${state(update!)}`);
  s.log(`Last update:  ${lastUpdate(lastRun)}`);
  s.log(`Site:         ${(await s.siteAnswers()) ? "answers" : `does not answer (see ${join(agentLogsDir(s.setup.home), "site.log")})`}`);
}
