#!/usr/bin/env python3
"""Claude Code PreToolUse hook: block dangerous git commands before they run.

Reads the tool call as JSON on stdin. Exit code 2 blocks the call and shows the
message to the agent. Mirrors the rules in .githooks/ (which work for any tool)
and AGENTS.md. It only reads the command's text, so it is an early warning: a
script or shell function gets past it, and the git hooks then decide. Idea from Matt Pocock's git-guardrails-claude-code skill (MIT).
"""
import json
import os
import re
import shlex
import subprocess
import sys

RULES = [
    (r"\bgit\b.*\bpush\b.*(\s--force(?!-with-lease)\b|\s-f\b)",
     "plain force-push. Use --force-with-lease on your own task branch."),
    (r"\bgit\b.*\bpush\b.*(\s|:)(main|master)(\s|$)",
     "pushing to main. Push your task branch and open a PR."),
    (r"\bgit\b.*\breset\b.*--hard\b", "git reset --hard discards work."),
    (r"\bgit\b.*\bclean\b.*(\s-[a-zA-Z]*f|\s--force)", "git clean -f deletes untracked files."),
    (r"\bgit\b.*\b(checkout|restore)\b.*\s(--\s+)?\.(\s|$)", "discarding all local changes."),
    (r"\bgit\b.*\bbranch\b.*\s-D\s+(main|master)(\s|$)", "deleting main."),
]


def current_branch(cwd):
    try:
        out = subprocess.run(["git", "branch", "--show-current"], cwd=cwd,
                             capture_output=True, text=True, timeout=5)
        return out.stdout.strip()
    except Exception:
        return ""


def words(part):
    try:
        return shlex.split(part)
    except ValueError:  # a quote that closes in another part
        return part.split()


# Options that take the next word as their value.
GIT_VALUES = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}
PUSH_VALUES = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}


def git_call(part):
    """The git subcommand in this part, its arguments, and the folder given with -C."""
    args = words(part)
    start = next((i for i, w in enumerate(args) if os.path.basename(w) == "git"), None)
    if start is None:
        return None, [], None
    folder, i = None, start + 1
    while i < len(args) and args[i].startswith("-"):
        if args[i] == "-C" and i + 1 < len(args):
            folder = args[i + 1]
        i += 2 if args[i] in GIT_VALUES else 1
    return (args[i] if i < len(args) else None), args[i + 1:], folder


def pushes_main(args, branch):
    """Whether `git push <args>` run on this branch would update main."""
    names, skip = [], False
    for word in args:
        if skip:
            skip = False
        elif word in ("|", "&") or re.match(r"\d*[<>]|&>", word):
            break  # the rest isn't for git
        elif word.startswith("-"):
            skip = word in PUSH_VALUES
        else:
            names.append(word)
    targets = names[1:]  # after the remote
    if not targets:
        return branch in ("main", "master") and "--tags" not in args
    for target in targets:
        name = target.lstrip("+").split(":")[-1]
        if name in ("HEAD", "@"):
            name = branch
        if re.sub(r"^(refs/)?heads/", "", name) in ("main", "master"):
            return True
    return False


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    if data.get("tool_name") not in (None, "Bash"):
        return 0
    cmd = (data.get("tool_input") or {}).get("command", "") or ""
    cwd = data.get("cwd") or "."
    for part in re.split(r"&&|\|\||;|\n", cmd):
        if re.match(r"\s*cd\s", part):
            target = os.path.join(cwd, os.path.expanduser((words(part) + [""])[1]))
            if os.path.isdir(target):  # not for a variable, which we can't read
                cwd = target
        for pattern, why in RULES:
            if re.search(pattern, part):
                print(f"BLOCKED by git-guardrails: {why}\nCommand: {part.strip()}", file=sys.stderr)
                return 2
        command, args, folder = git_call(part)
        if command == "push" and pushes_main(args, current_branch(os.path.join(cwd, folder or ""))):
            print("BLOCKED by git-guardrails: this would push to main. Push your task "
                  f"branch and open a PR.\nCommand: {part.strip()}", file=sys.stderr)
            return 2
        if re.search(r"\bgit\b.*\bcommit(\s|$)", part) and current_branch(data.get("cwd")) in ("main", "master"):
            print("BLOCKED by git-guardrails: committing on main. Use /new-feature "
                  "to make a task branch first.", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
