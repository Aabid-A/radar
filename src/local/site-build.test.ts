import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liveBuild, noteServing, packagesCurrent, refreshSite, type BuildTools } from "./site-build";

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
    expect(await refresh(tools, "v1")).toMatchObject({ status: "ok", live: { dir: ".radar/a", version: "v1" } });
    expect(await refresh(tools, "v1")).toMatchObject({ status: "skipped", live: { dir: ".radar/a", version: "v1" } });
    expect(built).toEqual([".radar/a"]);
  });

  it("builds changed code in another folder, then makes that one live", async () => {
    const { tools } = fakeTools();
    await refresh(tools, "v1");
    expect(await refresh(tools, "v2")).toMatchObject({ status: "ok", live: { dir: ".radar/b", version: "v2" } });
    expect(liveBuild(root)).toEqual({ dir: ".radar/b", version: "v2" });
    expect(readFileSync(join(root, ".radar/a/page.js"), "utf8")).toBe("build 1");
  });

  it("keeps the last good build live and untouched when the new code doesn't build, and tries again next time", async () => {
    await refresh(fakeTools().tools, "v1");
    const broken = await refresh(fakeTools({ buildFails: true }).tools, "v2");
    expect(broken).toMatchObject({ status: "failed", live: { dir: ".radar/a", version: "v1" } });
    expect(broken.lines.at(-1)).toBe("The build failed: next build failed.");
    expect(liveBuild(root)).toEqual({ dir: ".radar/a", version: "v1" });
    expect(readFileSync(join(root, ".radar/a/page.js"), "utf8")).toBe("build 1");
    expect(await refresh(fakeTools().tools, "v3")).toMatchObject({ status: "ok", live: { version: "v3" } });
  });

  it("has nothing to serve when the very first build fails", async () => {
    expect((await refresh(fakeTools({ buildFails: true }).tools, "v1")).live).toBeUndefined();
  });

  it("doesn't build into a folder that a site which hasn't restarted still serves", async () => {
    const { tools, built } = fakeTools();
    await refresh(tools, "v1");
    noteServing(".radar/a", root);
    for (const v of ["v2", "v3", "v4"]) await refresh(tools, v);
    expect(built).toEqual([".radar/a", ".radar/b", ".radar/c", ".radar/b"]);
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
