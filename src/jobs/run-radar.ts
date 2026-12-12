import { spawn, type ChildProcess } from "node:child_process";
import { constants } from "node:os";
import { databaseLabel, loadLocalEnv } from "@/local/env";
import { SITE_LABEL } from "@/local/schedule";
import { noteServing, refreshSite } from "@/local/site-build";
import { openStoreFromEnv } from "@/store";

// `npm run radar`: start your own Radar on this laptop. Builds the site when the code changed, then serves it. When the
// new code doesn't build, it serves the last build that worked.
const db = databaseLabel(loadLocalEnv());
const port = process.env.PORT || "3000";

const site: { server?: ChildProcess } = {};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    if (site.server) site.server.kill(signal);
    else process.exit(128 + constants.signals[signal]); // still building: exiting stops the build
  });

const store = openStoreFromEnv();
await store.migrate();
const papers = (await store.listItems()).length;
await store.close();

// launchd tells a program which of its agents it runs as.
const agent = process.env.XPC_SERVICE_NAME === SITE_LABEL;
const { status, live } = await refreshSite({ serving: (dir) => noteServing(dir, { agent }) });
if (!live) {
  console.error("\nThe build failed (the reason is above). Radar did not start.");
  process.exit(1);
}
if (status === "failed") console.error("\nThe build failed (the reason is above). Serving the last build that worked.");
console.log(`\nRadar is running at http://localhost:${port}  (data: ${db}, ${papers} judged papers)`);
if (papers === 0) console.log("No papers yet: run `npm run update` in another terminal to fetch and judge some.");
console.log("Stop it with Ctrl+C.\n");
site.server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", port, "-H", "127.0.0.1"], {
  stdio: "inherit",
  env: { ...process.env, RADAR_BUILD_DIR: live.dir },
});
site.server.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
