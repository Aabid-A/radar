// Test fixture for update-lock.test.ts: one process racing others for update locks.
// Arguments: a start time, then one folder per trial. Trial i starts at start + i * 300 ms.
// The process stays alive until told to exit, so the locks it took stay held.
import { takeUpdateLock } from "./update-lock";

const [start, ...dirs] = process.argv.slice(2);
const results: boolean[] = [];
for (const [i, dir] of dirs.entries()) {
  const go = Number(start) + i * 300;
  while (Date.now() < go) {
    // Spin, so all processes start the trial together.
  }
  results.push(takeUpdateLock(dir).taken);
}
process.send?.(results);
process.on("message", () => process.exit(0));
