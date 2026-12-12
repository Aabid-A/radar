import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentServesLive, liveBuild, noteServing, packagesCurrent, refreshSite, type BuildTools } from "./site-build";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "radar-build-"));
  packages("1.0.0");
  lock("1.0.0");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const write = (file: string, text: string) => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
};
const lock = (next: string) => write("package-lock.json", JSON.stringify({ packages: { "": {}, "node_modules/next": { version: next }, "node_modules/linux-only": { version: "1.0.0", optional: true } } }));
/** What npm leaves behind after installing. */
const packages = (next: string, dir = "") => write(join(dir, "node_modules/.package-lock.json"), JSON.stringify({ packages: { "node_modules/next": { version: next } } }));
const installedNext = () => JSON.parse(readFileSync(join(root, "node_modules/.package-lock.json"), "utf8")).packages["node_modules/next"].version as string;

/** Stand-in tools: a build writes the marker Next writes last. */
function fakeTools({ buildFails = false, installFails = false } = {}) {
  const built: string[] = [];
  const installs: string[] = [];
  const seen: string[] = [];
  const tools: BuildTools = {
    install: async (dir) => {
      installs.push(dir);
      if (installFails) throw new Error("npm ci failed");
      const wanted = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8")).packages["node_modules/next"].version as string;
      packages(wanted, dir.slice(root.length + 1));
    },
    build: async (dir) => {
      built.push(dir);
      seen.push(installedNext());
      write(join(dir, "page.js"), `build ${built.length}`);
      if (buildFails) throw new Error("next build failed");
      write(join(dir, "BUILD_ID"), "x");
    },
  };
  return { tools, built, installs, seen };
}
const refresh = (tools: BuildTools, version: string) => {
  const lines: string[] = [];
  return refreshSite({ tools, root, version: () => version, log: (l) => void lines.push(l) }).then((r) => ({ ...r, lines }));
};

describe("refreshSite", () => {
  it("builds the first time, and not again for the same code", async () => {
    const { tools, built } = fakeTools();
    expect(await refresh(tools, "v1")).toMatchObject({ status: "ok", live: { dir: ".radar/build-1", version: "v1" } });
    expect(await refresh(tools, "v1")).toMatchObject({ status: "skipped", live: { dir: ".radar/build-1", version: "v1" } });
    expect(built).toEqual([".radar/build-1"]);
  });

  it("builds changed code in another folder, then makes that one live", async () => {
    const { tools } = fakeTools();
    await refresh(tools, "v1");
    expect(await refresh(tools, "v2")).toMatchObject({ status: "ok", live: { dir: ".radar/build-2", version: "v2" } });
    expect(liveBuild(root)).toEqual({ dir: ".radar/build-2", version: "v2" });
    expect(readFileSync(join(root, ".radar/build-1/page.js"), "utf8")).toBe("build 1");
  });

  it("keeps the last good build live and untouched when the new code doesn't build, and tries again next time", async () => {
    await refresh(fakeTools().tools, "v1");
    const broken = await refresh(fakeTools({ buildFails: true }).tools, "v2");
    expect(broken).toMatchObject({ status: "failed", live: { dir: ".radar/build-1", version: "v1" } });
    expect(broken.lines.at(-1)).toBe("The build failed: next build failed.");
    expect(liveBuild(root)).toEqual({ dir: ".radar/build-1", version: "v1" });
    expect(readFileSync(join(root, ".radar/build-1/page.js"), "utf8")).toBe("build 1");
    expect(await refresh(fakeTools().tools, "v3")).toMatchObject({ status: "ok", live: { version: "v3" } });
  });

  it("has nothing to serve when the very first build fails", async () => {
    expect((await refresh(fakeTools({ buildFails: true }).tools, "v1")).live).toBeUndefined();
  });

  it("doesn't build into a folder that a running site serves, however many run", async () => {
    const { tools, built } = fakeTools();
    const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    try {
      await refresh(tools, "v1");
      noteServing(".radar/build-1", { root, pid: other.pid });
      await refresh(tools, "v2");
      noteServing(".radar/build-2", { root }); // a second site, as when `npm run radar` is started by hand
      for (const v of ["v3", "v4", "v5"]) await refresh(tools, v);
      expect(built.map((d) => d.at(-1))).toEqual(["1", "2", "3", "4", "3"]);
    } finally {
      other.kill();
    }
  });

  it("uses the folder of a site that has stopped again", async () => {
    const { tools, built } = fakeTools();
    await refresh(tools, "v1");
    noteServing(".radar/build-1", { root, pid: 2 ** 22 + 12345 }); // no such process
    await refresh(tools, "v2");
    await refresh(tools, "v3");
    expect(built.at(-1)).toBe(".radar/build-1");
    expect(readdirSync(join(root, ".radar/serving"))).toEqual([]);
  });

  it("tells a starting site its folder whether it built, had nothing to build or failed, before the build is live", async () => {
    const told: [string, string | undefined][] = [];
    const start = (version: string, options = {}) =>
      refreshSite({ tools: fakeTools(options).tools, root, version: () => version, log: () => {}, serving: (dir) => void told.push([dir, liveBuild(root)?.version]) });
    await start("v1");
    await start("v1");
    await start("v2", { buildFails: true });
    expect(told).toEqual([[".radar/build-1", undefined], [".radar/build-1", "v1"], [".radar/build-1", "v1"]]);
  });

  it("knows when the autopilot's site serves an older build, whatever else was started by hand", async () => {
    const { tools } = fakeTools();
    await refresh(tools, "v1");
    expect(agentServesLive(root)).toBe(false); // a site from before builds were noted
    noteServing(".radar/build-1", { root, agent: true });
    expect(agentServesLive(root)).toBe(true);
    await refresh(tools, "v2");
    noteServing(".radar/build-2", { root });
    expect(agentServesLive(root)).toBe(false);
  });

  it("gives up on a lock that stays held, and keeps the live build", async () => {
    const { tools } = fakeTools();
    await refresh(tools, "v1");
    write(".radar/update.lock", JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    const lines: string[] = [];
    const r = await refreshSite({ tools, root, version: () => "v2", lockLimitMs: 0, log: (l) => void lines.push(l) });
    expect(r).toMatchObject({ status: "failed", live: { version: "v1" } });
    expect(lines).toEqual(["Another build is running. Waiting for it...", `The build failed: another one seems stuck (process ${process.pid}).`]);
  });

  it("builds every time outside a git checkout", async () => {
    const { tools, built } = fakeTools();
    await refresh(tools, "");
    await refresh(tools, "");
    expect(built).toHaveLength(2);
  });

  it("runs one build at a time", async () => {
    const { tools, built } = fakeTools();
    const slow: BuildTools = { ...tools, build: async (dir) => (await new Promise((r) => setTimeout(r, 100)), tools.build(dir)) };
    const results = await Promise.all([refresh(slow, "v1"), refresh(slow, "v1")]);
    expect(results.map((r) => r.status).sort()).toEqual(["ok", "skipped"]);
    expect(built).toHaveLength(1);
    expect(existsSync(join(root, ".radar/update.lock"))).toBe(false);
  });
});

describe("refreshSite with changed packages", () => {
  it("builds with the new packages and keeps them", async () => {
    lock("2.0.0");
    const { tools, installs, seen } = fakeTools();
    expect((await refresh(tools, "v1")).status).toBe("ok");
    expect(installs).toEqual([join(root, ".radar/packages")]);
    expect(seen).toEqual(["2.0.0"]);
    expect(installedNext()).toBe("2.0.0");
    expect(existsSync(join(root, ".radar/old-packages"))).toBe(false);
  });

  it("puts the old packages back when the build fails", async () => {
    lock("2.0.0");
    const { tools, seen } = fakeTools({ buildFails: true });
    expect((await refresh(tools, "v1")).status).toBe("failed");
    expect(seen).toEqual(["2.0.0"]);
    expect(installedNext()).toBe("1.0.0");
  });

  it("changes nothing when the install fails", async () => {
    lock("2.0.0");
    const { tools, built } = fakeTools({ installFails: true });
    expect((await refresh(tools, "v1")).status).toBe("failed");
    expect(built).toEqual([]);
    expect(installedNext()).toBe("1.0.0");
  });
});

describe("packagesCurrent", () => {
  it("is true for this repository, as npm ci just installed it", () => expect(packagesCurrent()).toBe(true));

  it("accepts a missing optional package, and notices another version, a missing one and a removed one", () => {
    expect(packagesCurrent(root)).toBe(true);
    lock("1.0.1");
    expect(packagesCurrent(root)).toBe(false);
    write("package-lock.json", JSON.stringify({ packages: { "": {}, "node_modules/next": { version: "1.0.0" }, "node_modules/new": { version: "1.0.0" } } }));
    expect(packagesCurrent(root)).toBe(false);
    write("package-lock.json", JSON.stringify({ packages: { "": {} } }));
    expect(packagesCurrent(root)).toBe(false);
  });
});
