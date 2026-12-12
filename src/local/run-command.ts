import { spawn } from "node:child_process";

const FORCE_AFTER_MS = 5_000;

type Options = {
  /** What to call the command when it fails. */
  name: string;
  /** Stop the command when this process exits. Without it, the command is left to finish on its own. */
  stopOnExit: boolean;
  /** Stopped after this long: asked first, and forced five seconds later. */
  timeoutMs: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Gets what the command prints. Without it, the output is dropped. */
  onOutput?: (chunk: Buffer) => void;
};

/**
 * Run a command without blocking, so a stop signal meanwhile is still handled. It gets its own process group: a Ctrl+C in
 * the terminal doesn't reach it, and stopping it also stops the helpers it started (git-remote-https, Next's workers).
 */
export function runInBackground(command: string, args: string[], { name, stopOnExit, timeoutMs, cwd, env, onOutput }: Options): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: onOutput ? ["ignore", "pipe", "pipe"] : "ignore" });
    const kill = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal);
      } catch {
        // Already ended.
      }
    };
    const stop = () => kill("SIGTERM");
    let late = false;
    let force: NodeJS.Timeout | undefined;
    const timer = setTimeout(() => {
      late = true;
      stop();
      force = setTimeout(() => kill("SIGKILL"), FORCE_AFTER_MS);
    }, timeoutMs);
    if (stopOnExit) process.once("exit", stop);
    const ended = (problem?: Error) => {
      clearTimeout(timer);
      clearTimeout(force);
      process.off("exit", stop);
      if (problem) fail(problem);
      else done();
    };
    if (onOutput) {
      child.stdout?.on("data", onOutput);
      child.stderr?.on("data", onOutput);
    }
    child.once("error", ended);
    child.once("close", (code) => ended(late ? new Error(`${name} took too long and was stopped`) : code === 0 ? undefined : new Error(`${name} failed`)));
  });
}
