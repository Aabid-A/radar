import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pullFastForward } from "./autopilot-git";

// The guards that keep commits and pushes off main: .githooks/, turned on by `npm ci`, and the Claude Code guardrail hook.
const repo = resolve(import.meta.dirname, "../..");
const { prepare } = (JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { scripts: { prepare: string } }).scripts;

let dir: string;
let clone: string;
let env: NodeJS.ProcessEnv;

const run = (command: string, args: string[], cwd = clone, extra: Record<string, string> = {}) => {
  const r = spawnSync(command, args, { cwd, env: { ...env, ...extra }, encoding: "utf8" });
  return { code: r.status, output: r.stdout + r.stderr };
};
const git = (args: string[], cwd = clone) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sh = (script: string, cwd = clone) => run("bash", ["-c", script], cwd);
const npmCi = (cwd = clone, extra: Record<string, string> = {}) => run("npm", ["ci", "--offline", "--no-audit", "--no-fund"], cwd, extra);
const hooksPath = (cwd = clone) => run("git", ["config", "core.hooksPath"], cwd).output.trim();

/** A package like this one, without dependencies. */
function writePackage(to: string): void {
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, "package.json"), JSON.stringify({ name: "radar", version: "1.0.0", scripts: { prepare } }));
  writeFileSync(join(to, "package-lock.json"), JSON.stringify({ name: "radar", version: "1.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: "radar", version: "1.0.0" } } }));
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "radar-guards-")));
  clone = join(dir, "clone");
  env = {
    ...(Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|npm_|ALLOW_MAIN|SKIP_CHECKS)/i.test(k))) as NodeJS.ProcessEnv),
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: "1",
    ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((who) => [[`GIT_${who}_NAME`, "Test"], [`GIT_${who}_EMAIL`, "test@example.com"]])),
  };
  writePackage(clone);
  cpSync(join(repo, ".githooks"), join(clone, ".githooks"), { recursive: true });
  mkdirSync(join(clone, "scripts"));
  writeFileSync(join(clone, "scripts/check.sh"), "#!/bin/sh\necho \"checks ran, GIT_DIR=[$GIT_DIR]\"\n");
  chmodSync(join(clone, "scripts/check.sh"), 0o755);
  writeFileSync(join(clone, ".gitignore"), "node_modules\n");
  git(["init", "-q", "-b", "main"]);
  git(["add", "-A"]);
  git(["commit", "-qm", "start"]);
  git(["clone", "-q", "--bare", clone, join(dir, "origin.git")], dir);
  git(["remote", "add", "origin", join(dir, "origin.git")]);
  git(["fetch", "-q"]);
  git(["branch", "-q", "--set-upstream-to=origin/main"]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("npm ci", () => {
  it("turns the git hooks on, for worktrees too", () => {
    expect(hooksPath()).toBe("");
    expect(npmCi().code).toBe(0);
    expect(hooksPath()).toBe(".githooks");
    git(["worktree", "add", "-q", "-b", "agent/1-task", join(dir, "task")]);
    expect(hooksPath(join(dir, "task"))).toBe(".githooks");
  });

  it("turns them on when run in a worktree", () => {
    git(["worktree", "add", "-q", "-b", "agent/1-task", join(dir, "task")]);
    expect(npmCi(join(dir, "task")).code).toBe(0);
    expect(hooksPath()).toBe(".githooks");
  });

  it("leaves hooks that are already set alone", () => {
    git(["config", "core.hooksPath", "/worker/hooks"]);
    expect(npmCi().code).toBe(0);
    expect(hooksPath()).toBe("/worker/hooks");
  });

  it("works outside a git checkout, without git, and in the autopilot's package folder", () => {
    writePackage(join(dir, "hosted"));
    expect(npmCi(join(dir, "hosted")).code).toBe(0);

    // Only node, npm and a shell on PATH.
    mkdirSync(join(dir, "bin"));
    for (const tool of ["node", "npm", "sh"]) execFileSync("ln", ["-s", execFileSync("which", [tool], { encoding: "utf8" }).trim(), join(dir, "bin", tool)]);
    expect(npmCi(clone, { PATH: join(dir, "bin") }).code).toBe(0);

    writePackage(join(clone, ".radar/packages"));
    expect(npmCi(join(clone, ".radar/packages")).code).toBe(0);
    expect(hooksPath()).toBe("");
  });
});

describe("the git hooks", () => {
  beforeEach(() => void git(["config", "core.hooksPath", ".githooks"]));
  const onOrigin = () => git(["rev-parse", "main"], join(dir, "origin.git"));
  const commitAnyway = () => git(["-c", "core.hooksPath=/dev/null", "commit", "-q", "--allow-empty", "-m", "slipped in"]);

  it.each(["git commit --allow-empty -m x", 'g() { git "$@"; }; g commit --allow-empty -m x'])("refuse a commit on main: %s", (command) => {
    const before = git(["rev-parse", "HEAD"]);
    const r = sh(command);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("Blocked: committing on main");
    expect(git(["rev-parse", "HEAD"])).toBe(before);
  });

  it.each([
    "git push",
    "git push origin HEAD",
    "git push origin 'main'",
    "git push origin HEAD:refs/heads/main",
    'g() { git "$@"; }; g push origin main',
    "echo 'git push origin main' > push.sh; bash push.sh",
  ])("refuse a push to main: %s", (command) => {
    commitAnyway();
    const before = onOrigin();
    const r = sh(command);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("Blocked: pushing to main");
    expect(onOrigin()).toBe(before);
  });

  it("let a task branch through after the checks, which don't see this repository's git variables", () => {
    git(["worktree", "add", "-q", "-b", "agent/1-task", join(dir, "task")]);
    expect(sh("git commit -q --allow-empty -m x && git push origin HEAD", join(dir, "task"))).toMatchObject({ code: 0, output: expect.stringContaining("checks ran, GIT_DIR=[]") });
  });

  it("let the autopilot's pull through", async () => {
    git(["clone", "-q", join(dir, "origin.git"), join(dir, "other")], dir);
    git(["commit", "-q", "--allow-empty", "-m", "new"], join(dir, "other"));
    git(["push", "-q", "origin", "main"], join(dir, "other"));
    const result = await pullFastForward((...args) => git(args), {
      fetch: async () => void git(["fetch", "-q", "origin", "main"]),
      merge: async () => void git(["merge", "-q", "--ff-only", "origin/main"]),
    });
    expect(result.status).toBe("pulled");
    expect(git(["log", "-1", "--format=%s"])).toBe("new");
  });
});

describe("the guardrail hook", () => {
  const guard = (command: string, cwd = clone) =>
    spawnSync("python3", [join(repo, ".claude/hooks/git-guardrails.py")], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd }), env, encoding: "utf8" }).status;
  let task: string;
  beforeEach(() => {
    task = join(dir, "task");
    git(["worktree", "add", "-q", "-b", "agent/1-task", task]);
  });

  it.each([
    "git push",
    "git push origin HEAD",
    "git push origin 'main'",
    "git push origin HEAD:refs/heads/main",
    "git push origin main",
    "git push -u origin +main 2>&1 | tail -1",
    "git push 2>&1 | tail -1",
    "git status && git push origin @",
    "git commit -m x",
  ])("blocks on main: %s", (command) => expect(guard(command)).toBe(2));

  it.each(["git push origin 'main'", "git push origin HEAD:refs/heads/main", "git push origin HEAD:main"])("blocks on a task branch: %s", (command) => expect(guard(command, task)).toBe(2));

  it.each(["git push", "git push -u origin HEAD", "git push origin agent/1-task", "git push --force-with-lease origin HEAD:refs/heads/agent/1-task", "git push origin main-menu", "git commit -m x"])(
    "allows on a task branch: %s",
    (command) => expect(guard(command, task)).toBe(0),
  );

  it.each([
    "git switch -c agent/2-x && git push -u origin HEAD",
    "git checkout agent/1-task && git push",
    "gh pr checkout 5 && git push",
    "git branch -m agent/2-x && git push -u origin HEAD",
    "cd TASK && git push",
    "(cd TASK && git push -u origin HEAD 2>&1 | tail -3)",
    'WT=TASK; cd "$WT" && git push -u origin HEAD',
    "pushd TASK; git push",
    "git -C TASK push origin HEAD",
    "git --git-dir=TASK/.git push origin HEAD",
    "git push \\\n  -u origin agent/1-task",
  ])("started on main, leaves a push that may come from elsewhere to the git hooks: %s", (command) => expect(guard(command.replaceAll("TASK", task))).toBe(0));

  it.each([
    "(cd MAIN && git status -s) && git push -q -u origin HEAD",
    "git -C MAIN switch main && git push -u origin HEAD",
    "git push origin agent/1-task |tee 'main'",
    "git push origin agent/1-task # not 'main'",
  ])("started on a task branch, allows: %s", (command) => expect(guard(command.replaceAll("MAIN", clone), task)).toBe(0));

  it.each(['cd "$WT" && git push origin HEAD:refs/heads/main', "git push \\\n  origin 'main'", "(git push origin 'main')", "sleep 1 & git push origin 'main'"])(
    "blocks a push that names main, from anywhere: %s",
    (command) => expect(guard(command, task)).toBe(2),
  );

  it.each([
    "cat > body.md <<'E'\nRun this:\ngit push\nE\ngh pr create --body-file body.md",
    "gh issue create --body 'Run this:\ngit push\ngit push origin HEAD:refs/heads/main\nDone'",
    "gh pr create --body 'run; git push now'",
    "echo git push",
    "git push --help",
  ])("allows text that only mentions a push: %s", (command) => expect(guard(command)).toBe(0));

  it("keeps the hooks' own override, and survives odd input", () => {
    for (const command of ["ALLOW_MAIN=1 SKIP_CHECKS=1 git push", "", "echo 'push", "git", "git -C", "git push -o", "push <<E", "push ;;(&"]) expect(guard(command, task), command).toBe(0);
    expect(guard("ALLOW_MAIN=1 SKIP_CHECKS=1 git push")).toBe(0);
  });

  it("allows what doesn't push main: tags, and other commands", () => {
    for (const command of ["git push --tags", "git push origin v1.0", "git pull", "git log --grep push", "npm run push"]) expect(guard(command)).toBe(0);
  });
});
