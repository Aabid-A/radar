import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadLocalEnv } from "@/local/env";
import { openStoreFromEnv } from "@/store";

// `npm run radar`: start your own Radar on this laptop. Builds the site when the code changed, then serves it.
const db = loadLocalEnv();
const port = process.env.PORT || "3000";
const next = "node_modules/.bin/next";
const marker = ".next/radar-built-from";

const version = (): string => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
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
const server = spawn(next, ["start", "-p", port], { stdio: "inherit", env: process.env });
server.on("exit", (code) => process.exit(code ?? 0));
