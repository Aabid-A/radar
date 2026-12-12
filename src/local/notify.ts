import { execFile } from "node:child_process";

/** Show a Mac notification. Quietly does nothing elsewhere or if the command fails: a notification must never fail a run. */
export function notify(title: string, message: string, platform = process.platform): void {
  if (platform !== "darwin") return;
  const quote = (s: string) => `"${s.replace(/[\\"]/g, "\\$&").replace(/\n/g, " ")}"`;
  execFile("osascript", ["-e", `display notification ${quote(message)} with title ${quote(title)}`], () => {});
}

/** The notification text for a run that failed or ended with an error: the step and the log. */
export function failureMessage(failed: { step: string; reason: string } | undefined, log: string | undefined): string {
  const where = log ? `See data/logs/${log}.` : "See data/logs/.";
  return `${failed ? `${failed.step} failed: ${failed.reason}` : "The update failed."} ${where}`;
}
