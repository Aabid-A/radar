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


PROTECTED = {"main", "master"}
SEPARATORS = ";&|()\n"
MAX_LENGTH = 100_000  # reading a longer command would hold it up
# Options that take the next word as their value.
GIT_VALUES = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}
PUSH_VALUES = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}
# What may stand before a command, besides variables.
BEFORE = {"sudo", "env", "command", "exec", "time", "nohup", "then", "do", "else", "if", "!", "{"}
# After one of these, the folder or branch may be another one.
MOVES = {"cd", "pushd", "popd", "switch", "checkout", "branch"}


def simple_commands(cmd):
    """The commands in `cmd` as lists of words, up to the first heredoc. Quoted text stays one word."""
    text = cmd.replace("\\\n", " ").split("<<")[0]
    lexer = shlex.shlex(text, posix=True, punctuation_chars=SEPARATORS)
    lexer.whitespace, lexer.whitespace_split, lexer.commenters = " \t\r", True, ""
    command = []
    try:
        for word in lexer:
            if word and set(word) <= set(SEPARATORS):
                yield command
                command = []
            else:
                command.append(word)
    except ValueError:  # a quote that never closes
        return
    yield command


def push_targets(args):
    """The branches `git push <args>` updates. HEAD is the current branch."""
    names, skip = [], False
    for word in args:
        if skip:
            skip = False
        elif re.match(r"#|\d*[<>]", word):
            break  # a comment or a redirect
        elif word.startswith("-"):
            skip = word in PUSH_VALUES
        else:
            names.append(word)
    if len(names) < 2 and {"-h", "--help", "--tags"} & set(args):
        return set()
    targets = [name.lstrip("+").split(":")[-1] for name in names[1:]] or ["HEAD"]  # names[0] is the remote
    return {"HEAD" if t == "@" else re.sub(r"^(refs/)?heads/", "", t) for t in targets}


def pushes_main(cmd, cwd):
    """Whether `cmd` clearly pushes to main: by name, or from main with nothing before it that may have moved."""
    moved = False
    for args in simple_commands(cmd):
        before = []
        while args and (args[0] in BEFORE or re.match(r"\w+=", args[0])):
            before.append(args.pop(0))
        sub = 1
        while sub < len(args) and args[sub].startswith("-"):
            sub += 2 if args[sub] in GIT_VALUES else 1
        # ALLOW_MAIN=1 is the git hooks' own override.
        if args[:1] == ["git"] and args[sub:sub + 1] == ["push"] and "ALLOW_MAIN=1" not in before:
            targets = push_targets(args[sub + 1:])
            if targets & PROTECTED:
                return True
            from_here = not moved and sub == 1 and not any(w.startswith("GIT_DIR=") for w in before)
            if "HEAD" in targets and from_here and current_branch(cwd) in PROTECTED:
                return True
        moved = moved or bool(MOVES & set(args))
    return False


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
    if "push" in cmd and len(cmd) <= MAX_LENGTH and pushes_main(cmd, data.get("cwd") or "."):
        print("BLOCKED by git-guardrails: this would push to main. Push your task "
              "branch and open a PR.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
