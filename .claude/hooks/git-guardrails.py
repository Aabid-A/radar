#!/usr/bin/env python3
"""Claude Code PreToolUse hook: block dangerous git commands before they run.

Reads the tool call as JSON on stdin. Exit code 2 blocks the call and shows the
message to the agent. Mirrors the rules in .githooks/ (which work for any tool)
and AGENTS.md. It only reads the command's text, so it is an early warning: a
script or shell function gets past it. When it can't tell which branch a push
comes from it lets the push through, and the git hooks decide.
Idea from Matt Pocock's git-guardrails-claude-code skill (MIT).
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


def words(text):
    try:
        return shlex.split(text)
    except ValueError:  # a quote that closes in another part
        return text.split()


# Options that take the next word as their value.
GIT_VALUES = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}
PUSH_VALUES = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}
# What may stand before a command, besides variables.
BEFORE = {"sudo", "env", "command", "exec", "time", "nohup", "then", "do", "else", "if", "!", "{"}
UNKNOWN = ""


def pushes_main(args, branch):
    """Whether `git push <args>` run on this branch would update main."""
    names, skip = [], False
    for word in args:
        if skip:
            skip = False
        elif word == "&" or re.match(r"\d*[<>]|&>", word):
            break  # the rest isn't for git
        elif word.startswith("-"):
            skip = word in PUSH_VALUES
        else:
            names.append(word)
    if {"-h", "--help", "--tags"} & set(args) and len(names) < 2:
        return False
    for target in names[1:] or ["HEAD"]:  # after the remote
        name = target.lstrip("+").split(":")[-1]
        if name in ("HEAD", "@"):
            name = branch
        if re.sub(r"^(refs/)?heads/", "", name) in ("main", "master"):
            return True
    return False


def find_push_to_main(cmd, cwd):
    """The first simple command in `cmd` that would push to main, or None."""
    cmd = cmd.replace("\\\n", " ")
    # The text of a heredoc is data, not commands.
    cmd = re.sub(r"<<-?\s*(['\"]?)(\w+)\1(.*)\n(?:.*\n)*?\s*\2(?=\n|$)", r"\3", cmd)
    branch = None  # not looked up yet
    for part in re.split(r"[;&|\n]{2}|[;|\n]", cmd):
        args = words(part.strip().lstrip("("))
        args = [w.rstrip(")") for w in args]
        before = []
        while args and (args[0] in BEFORE or re.match(r"\w+=", args[0])):
            before.append(args.pop(0))
        if not args:
            continue
        if args[0] in ("cd", "pushd", "popd"):
            folder = next((w for w in args[1:] if not w.startswith("-")), None)
            target = os.path.join(cwd, os.path.expanduser(folder)) if folder else ""
            known = os.path.isdir(target)  # a variable, for one, isn't
            cwd, branch = (target, None) if known else (cwd, UNKNOWN)
        if os.path.basename(args[0]) != "git":
            continue
        here, i = branch, 1
        if any(w.startswith("GIT_DIR=") for w in before):
            here = UNKNOWN
        while i < len(args) and args[i].startswith("-"):
            if args[i].startswith("--git-dir"):
                here = UNKNOWN
            elif args[i] == "-C" and i + 1 < len(args):
                target = os.path.join(cwd, os.path.expanduser(args[i + 1]))
                here = current_branch(target)  # UNKNOWN when there is no such folder
            i += 2 if args[i] in GIT_VALUES else 1
        command, rest = (args[i] if i < len(args) else ""), args[i + 1:]
        if command in ("switch", "checkout"):
            branch = rest[0] if len(rest) == 1 and rest[0] in ("main", "master") else UNKNOWN
        if command == "push" and "ALLOW_MAIN=1" not in before:  # the hooks' own override
            if pushes_main(rest, current_branch(cwd) if here is None else here):
                return part.strip()
    return None


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    if data.get("tool_name") not in (None, "Bash"):
        return 0
    cmd = (data.get("tool_input") or {}).get("command", "") or ""
    for part in re.split(r"&&|\|\||;|\n", cmd):
        for pattern, why in RULES:
            if re.search(pattern, part):
                print(f"BLOCKED by git-guardrails: {why}\nCommand: {part.strip()}", file=sys.stderr)
                return 2
        if re.search(r"\bgit\b.*\bcommit(\s|$)", part) and current_branch(data.get("cwd")) in ("main", "master"):
            print("BLOCKED by git-guardrails: committing on main. Use /new-feature "
                  "to make a task branch first.", file=sys.stderr)
            return 2
    push = find_push_to_main(cmd, data.get("cwd") or ".")
    if push:
        print("BLOCKED by git-guardrails: this would push to main. Push your task branch "
              f"and open a PR.\nCommand: {push}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
