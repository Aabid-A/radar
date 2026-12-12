import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentFiles, findNodeAndNpm, restartSite, scheduleOff, scheduleOn, scheduleStatus, SITE_LABEL, trimAgentLogs, UPDATE_LABEL, type ScheduleSystem } from "./schedule";

const paths = { repo: "/Users/me/radar", node: "/opt/node/bin/node", npm: "/opt/node/bin/npm", home: "/Users/me", port: "3000" };
const siteFile = "/Users/me/Library/LaunchAgents/local.radar.site.plist";
const updateFile = "/Users/me/Library/LaunchAgents/local.radar.update.plist";

/** A stand-in Mac: launchd keeps a stopped agent around for `slowStop` checks, as the real one does, and refuses to load it meanwhile. */
function fakeMac({ slowStop = 0, siteUp = false, repo = paths.repo, refuse = false } = {}) {
  const files = new Map<string, string>();
  const loaded = new Map<string, number>(); // label -> checks left until it is gone (Infinity while on)
  const calls: string[] = [];
  const lines: string[] = [];
  const system: ScheduleSystem = {
    setup: { ...paths, repo },
    uid: 501,
    launchctl: (verb = "", target = "", file = "") => {
      const label = (file || target).split("/").at(-1)!.replace(".plist", "");
      if (verb === "print") {
        const left = loaded.get(label);
        if (left === undefined) return { code: 113, output: "Could not find service" };
        if (left <= 0) loaded.delete(label);
        else loaded.set(label, left - 1);
        return { code: left <= 0 ? 113 : 0, output: "" };
      }
      calls.push(`${verb} ${label}`);
      if (verb === "bootout") loaded.set(label, slowStop);
      else if (refuse || loaded.has(label)) return { code: 5, output: "Bootstrap failed: 5: Input/output error" };
      else loaded.set(label, Infinity);
      return { code: 0, output: "" };
    },
    readFile: (f) => files.get(f),
    writeFile: (f, c) => void files.set(f, c),
    removeFile: (f) => void files.delete(f),
    siteAnswers: async () => siteUp,
    wait: async () => {},
    log: (l) => void lines.push(l),
  };
  return { system, files, loaded, calls, lines };
}

describe("agentFiles", () => {
  const [site, update] = agentFiles(paths);

  it("keeps the site up: started at login, restarted when it stops", () => {
    expect(site).toMatchObject({ label: SITE_LABEL, file: siteFile });
    expect(site!.content).toContain("<string>local.radar.site</string>");
    expect(site!.content).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(site!.content).toMatch(/<key>KeepAlive<\/key>\s*<true\/>/);
    expect(site!.content).toMatch(/<string>run<\/string>\s*<string>radar<\/string>/);
    expect(site!.content).not.toContain("StartCalendarInterval");
  });

  it("starts an autopilot run at 06:30 and at login, and not again when it ends", () => {
    expect(update).toMatchObject({ label: UPDATE_LABEL, file: updateFile });
    expect(update!.content).toMatch(/<key>Hour<\/key>\s*<integer>6<\/integer>\s*<key>Minute<\/key>\s*<integer>30<\/integer>/);
    expect(update!.content).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(update!.content).toMatch(/<string>run<\/string>\s*<string>autopilot<\/string>/);
    expect(update!.content).not.toContain("KeepAlive");
  });

  it("uses absolute paths, with the owner's Node first on PATH", () => {
    for (const a of [site!, update!]) {
      expect(a.content).toMatch(/<array>\s*<string>\/opt\/node\/bin\/node<\/string>\s*<string>\/opt\/node\/bin\/npm<\/string>/);
      expect(a.content).toMatch(/<key>WorkingDirectory<\/key>\s*<string>\/Users\/me\/radar<\/string>/);
      expect(a.content).toMatch(/<key>PATH<\/key>\s*<string>\/opt\/node\/bin:.*\/usr\/bin:\/bin/);
    }
  });

  it("escapes a folder name that would break the file", () => {
    expect(agentFiles({ ...paths, repo: "/Users/me/R&D <radar>" })[0]!.content).toContain("<string>/Users/me/R&amp;D &lt;radar&gt;</string>");
  });
});

describe("trimAgentLogs", () => {
  it("keeps the newest part of a log that grew too long, and leaves a short or missing one alone", () => {
    const home = mkdtempSync(join(tmpdir(), "radar-home-"));
    const logs = join(home, "Library", "Logs", "Radar");
    trimAgentLogs(home);
    mkdirSync(logs, { recursive: true });
    writeFileSync(join(logs, "site.log"), "short\n");
    writeFileSync(join(logs, "update.log"), `${"x".repeat(1_000_001)}newest\n`);
    trimAgentLogs(home);
    expect(readFileSync(join(logs, "site.log"), "utf8")).toBe("short\n");
    const trimmed = readFileSync(join(logs, "update.log"), "utf8");
    expect(trimmed).toHaveLength(100_000);
    expect(trimmed.endsWith("newest\n")).toBe(true);
    rmSync(home, { recursive: true, force: true });
  });
});

describe("findNodeAndNpm", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("keeps the link on PATH, so a Homebrew upgrade doesn't break it, and skips node_modules", () => {
    const root = mkdtempSync(join(tmpdir(), "radar-node-"));
    dirs.push(root);
    const file = (...p: string[]) => {
      mkdirSync(dirname(join(root, ...p)), { recursive: true });
      writeFileSync(join(root, ...p), "");
      return join(root, ...p);
    };
    const running = file("Cellar", "22.1", "bin", "node");
    file("Cellar", "22.1", "bin", "npm");
    file("other", "node");
    file("other", "npm");
    mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
    symlinkSync(running, join(root, "node_modules", ".bin", "node"));
    symlinkSync(join(root, "Cellar", "22.1"), join(root, "opt"));
    const PATH = [join(root, "node_modules", ".bin"), join(root, "other"), join(root, "opt", "bin")].join(":");
    expect(findNodeAndNpm({ PATH }, running)).toEqual({ node: join(root, "opt", "bin", "node"), npm: join(root, "opt", "bin", "npm") });
  });

  it("falls back to the running Node and the npm that started it", () => {
    expect(findNodeAndNpm({ PATH: "/nowhere", npm_execpath: "/x/npm-cli.js" }, "/x/node")).toEqual({ node: "/x/node", npm: "/x/npm-cli.js" });
    expect(() => findNodeAndNpm({ PATH: "/nowhere" }, "/x/node")).toThrow("npm was not found");
  });
});

describe("scheduleOn", () => {
  it("writes and loads both agents", async () => {
    const mac = fakeMac();
    await scheduleOn(mac.system);
    expect([...mac.files.keys()]).toEqual([siteFile, updateFile]);
    expect(mac.calls).toEqual(["bootstrap local.radar.site", "bootstrap local.radar.update"]);
    expect(mac.lines[0]).toMatch(/The autopilot is on\..*If one is due now, it has started\./);
  });

  it("leaves running agents alone when nothing changed", async () => {
    const mac = fakeMac();
    await scheduleOn(mac.system);
    mac.calls.length = 0;
    await scheduleOn(mac.system);
    expect(mac.calls).toEqual([]);
    expect(mac.lines.at(-1)).toBe("The autopilot is already on.");
  });

  it("rewrites both for a moved folder, waiting until launchd has stopped the old ones", async () => {
    const mac = fakeMac({ slowStop: 3 });
    await scheduleOn(mac.system);
    mac.calls.length = 0;
    await scheduleOn({ ...mac.system, setup: { ...paths, repo: "/Users/me/moved" } });
    expect(mac.calls).toEqual(["bootout local.radar.site", "bootout local.radar.update", "bootstrap local.radar.site", "bootstrap local.radar.update"]);
    for (const content of mac.files.values()) expect(content).toContain("<string>/Users/me/moved</string>");
  });

  it("restarts only the site for a changed port", async () => {
    const mac = fakeMac();
    await scheduleOn(mac.system);
    mac.calls.length = 0;
    await scheduleOn({ ...mac.system, setup: { ...paths, port: "4000" } });
    expect(mac.calls).toEqual(["bootout local.radar.site", "bootstrap local.radar.site"]);
    expect(mac.lines.at(-2)).not.toContain("it has started"); // the update agent was left alone
    expect(mac.files.get(siteFile)).toMatch(/<key>PORT<\/key>\s*<string>4000<\/string>/);
  });

  it("loads an agent whose file is there but which isn't loaded", async () => {
    const mac = fakeMac();
    await scheduleOn(mac.system);
    mac.loaded.delete(UPDATE_LABEL);
    mac.calls.length = 0;
    await scheduleOn(mac.system);
    expect(mac.calls).toEqual(["bootstrap local.radar.update"]);
  });

  it("says so when Radar already runs in a terminal", async () => {
    const mac = fakeMac({ siteUp: true });
    await scheduleOn(mac.system);
    expect(mac.lines[0]).toContain("already runs in another window");
  });

  it("fails with launchd's reason when an agent can't be loaded or stopped", async () => {
    await expect(scheduleOn(fakeMac({ refuse: true }).system)).rejects.toThrow("local.radar.site could not be loaded (Bootstrap failed: 5");
    const stuck = fakeMac({ slowStop: Infinity });
    await scheduleOn(stuck.system);
    await expect(scheduleOff(stuck.system)).rejects.toThrow("local.radar.site could not be stopped");
  });
});

describe("restartSite", () => {
  it("restarts the site agent, and only when it is loaded", async () => {
    const calls: string[] = [];
    const launchd = (loaded: boolean, code = 0) => ({
      uid: 501,
      launchctl: (...args: string[]) => {
        calls.push(args.join(" "));
        return { code: args[0] === "print" ? (loaded ? 0 : 113) : code, output: "" };
      },
    });
    expect(restartSite(launchd(true))).toBe("restarted");
    expect(calls).toEqual(["print gui/501/local.radar.site", "kickstart -k gui/501/local.radar.site"]);
    expect(restartSite(launchd(false))).toBe("off");
    expect(calls).toHaveLength(3);
    expect(restartSite(launchd(true, 1))).toBe("failed");
  });
});

describe("scheduleOff", () => {
  it("unloads both agents and removes their files", async () => {
    const mac = fakeMac({ slowStop: 2 });
    await scheduleOn(mac.system);
    await scheduleOff(mac.system);
    expect(mac.files.size).toBe(0);
    expect(mac.loaded.size).toBe(0);
  });

  it("is safe when the autopilot is already off", async () => {
    const mac = fakeMac();
    await scheduleOff(mac.system);
    expect(mac.calls).toEqual([]);
  });
});

describe("scheduleStatus", () => {
  const run = { startedAt: "2026-12-12T06:30:00", endedAt: "2026-12-12T06:55:00", outcome: "partial" as const, lines: [], waiting: 646, log: "update-x.log" };

  it("shows the agents, the last update and the site", async () => {
    const mac = fakeMac({ siteUp: true });
    await scheduleOn(mac.system);
    mac.lines.length = 0;
    await scheduleStatus(mac.system, run);
    expect(mac.lines).toEqual([
      "Site agent:   on",
      "Update agent: on",
      "Last update:  12 December at 06:55, partial: 646 papers wait for the next update (data/logs/update-x.log)",
      "Site:         answers",
    ]);
  });

  it("shows what is off, a failed update and where to look when the site is down", async () => {
    const mac = fakeMac();
    await scheduleStatus(mac.system, { ...run, outcome: "failed", waiting: 0, failed: { step: "Import", reason: "arXiv did not answer" } });
    expect(mac.lines).toEqual([
      "Site agent:   off",
      "Update agent: off",
      "Last update:  12 December at 06:55, failed: Import, arXiv did not answer (data/logs/update-x.log)",
      "Site:         does not answer (see /Users/me/Library/Logs/Radar/site.log)",
    ]);
  });

  it("counts one waiting paper as one", async () => {
    const mac = fakeMac();
    await scheduleStatus(mac.system, { ...run, waiting: 1 });
    expect(mac.lines[2]).toContain("1 paper waits for the next update");
  });

  it("says when the agents were set up from another folder, and when no update is recorded", async () => {
    const mac = fakeMac();
    await scheduleOn(mac.system);
    mac.lines.length = 0;
    await scheduleStatus({ ...mac.system, setup: { ...paths, repo: "/Users/me/moved" } }, undefined);
    expect(mac.lines[0]).toBe("Site agent:   on, but set up differently: run `npm run schedule` again");
    expect(mac.lines[2]).toBe("Last update:  none recorded yet");
  });
});
