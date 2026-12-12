import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { databaseLabel, loadLocalEnv } from "@/local/env";
import { openStoreFromEnv } from "@/store";

// `npm run radar`: start your own Radar on this laptop. Builds the site when the code changed, then serves it.
const db = databaseLabel(loadLocalEnv());
const port = process.env.PORT || "3000";
const next = "node_modules/.bin/next";
const marker = ".next/radar-built-from";

// What the last build was made from: the commit, the contents of edited and new files, and the mode (a few pages are
// fixed at build time). Empty outside a git checkout, which always builds.
const version = (): string => {
  try {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
    const hash = createHash("sha256").update(`${git("rev-parse", "HEAD")}\n${process.env.RADAR_MODE}\n`);
    for (const file of git("ls-files", "--modified", "--others", "--exclude-standard").split("\n").filter(Boolean).sort()) {
      hash.update(`${file}\n`);
      if (existsSync(file)) hash.update(readFileSync(file));
    }
    return hash.digest("hex");
  } catch {
    return "";
  }
};

const store = openStoreFromEnv();
await store.migrate();
const papers = (await store.listItems()).length;
await store.close();

const v = version();
if (!v || !existsSync(marker) || readFileSync(marker, "utf8") !== v) {
  console.log("Building Radar (only after the code changes; about a minute)...");
  try {
    execFileSync(next, ["build"], { stdio: "inherit", env: process.env });
  } catch {
    console.error("\nThe build failed (the reason is above). Radar did not start.");
    process.exit(1);
  }
  if (v) writeFileSync(marker, v);
}
console.log(`\nRadar is running at http://localhost:${port}  (data: ${db}, ${papers} judged papers)`);
if (papers === 0) console.log("No papers yet: run `npm run update` in another terminal to fetch and judge some.");
console.log("Stop it with Ctrl+C.\n");
const server = spawn(next, ["start", "-p", port, "-H", "127.0.0.1"], { stdio: "inherit", env: process.env });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
