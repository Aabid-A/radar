#!/usr/bin/env python3
"""Update the pinned "Factory digest" issue: what merged in the last 24 hours,
what is parked or needs the owner (and why), and what is in progress.

  python3 .github/scripts/digest.py --repo owner/name [--hours 24] [--dry-run]

Uses gh with GitHub's built-in token (REST only, plus a best-effort GraphQL
call to pin the issue when it is first created). No model.
"""
import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

TITLE = "Factory digest"


def gh(*args, check=True):
    out = subprocess.run(["gh", *args], capture_output=True, text=True)
    if check and out.returncode != 0:
        raise RuntimeError((out.stderr or out.stdout).strip()[:300])
    return out.stdout


def get_all(path):
    items, page = [], 1
    while True:
        sep = "&" if "?" in path else "?"
        batch = json.loads(gh("api", f"{path}{sep}per_page=100&page={page}") or "[]")
        items += batch
        if len(batch) < 100:
            return items
        page += 1


def when(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def one_line(text, limit=200):
    text = re.sub(r"<!--.*?-->", "", text or "", flags=re.S)
    line = next((l.strip() for l in text.splitlines() if l.strip() and not l.startswith("---")), "")
    return line if len(line) <= limit else line[: limit - 1] + "…"


def latest_comment(repo, number):
    comments = get_all(f"repos/{repo}/issues/{number}/comments")
    return comments[-1] if comments else None


def mentions(pr, n):
    return re.search(rf"(?<![\w/])#{n}\b", (pr.get("body") or "") + " " + pr["title"]) is not None


def build(repo, hours):
    now = datetime.now(timezone.utc)
    since = now - timedelta(hours=hours)
    closed = get_all(f"repos/{repo}/pulls?state=closed&sort=updated&direction=desc")
    merged = [p for p in closed if p.get("merged_at") and when(p["merged_at"]) >= since]
    open_prs = get_all(f"repos/{repo}/pulls?state=open")
    issues = [i for i in get_all(f"repos/{repo}/issues?state=open") if "pull_request" not in i]

    def labelled(i, name):
        return any(l["name"] == name for l in i["labels"])

    lines = [f"_Updated {now:%Y-%m-%d %H:%M} UTC by the `digest` workflow. Covers the last {hours} hours._", ""]

    lines += ["## Merged", ""]
    lines += [f"- #{p['number']} {p['title']}" for p in merged] or ["- Nothing merged."]

    lines += ["", "## Needs you (parked or needs-human)", ""]
    waiting = [i for i in issues if labelled(i, "parked") or labelled(i, "needs-human")]
    for i in waiting:
        tags = ", ".join(n for n in ("parked", "needs-human") if labelled(i, n))
        # the reason is the newest comment on the issue or on an open PR that refers to it
        candidates = [c for c in [latest_comment(repo, i["number"])] if c]
        for p in open_prs:
            if mentions(p, i["number"]):
                c = latest_comment(repo, p["number"])
                if c:
                    candidates.append(c)
        why = one_line(max(candidates, key=lambda c: c["created_at"])["body"]) if candidates else "no comment yet"
        lines.append(f"- #{i['number']} {i['title']} ({tags}): {why}")
    if not waiting:
        lines.append("- Nothing is waiting on you.")

    lines += ["", "## In progress", ""]
    busy = [i for i in issues if labelled(i, "in-progress")]
    for i in busy:
        prs = [f"#{p['number']}" for p in open_prs if mentions(p, i["number"])]
        lines.append(f"- #{i['number']} {i['title']}" + (f" (PR {', '.join(prs)})" if prs else ""))
    if not busy:
        lines.append("- Nothing in progress.")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--hours", type=int, default=24)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    body = build(a.repo, a.hours)
    if a.dry_run:
        print(body)
        return 0

    found = [i for i in get_all(f"repos/{a.repo}/issues?state=open")
             if i["title"] == TITLE and "pull_request" not in i]
    if found:
        n = found[0]["number"]
        gh("api", "-X", "PATCH", f"repos/{a.repo}/issues/{n}", "-f", f"body={body}")
        print(f"updated #{n}")
        return 0

    issue = json.loads(gh("api", "-X", "POST", f"repos/{a.repo}/issues", "-f", f"title={TITLE}", "-f", f"body={body}"))
    print(f"created #{issue['number']}")
    pinned = subprocess.run(["gh", "api", "graphql", "-f", "query=mutation($id: ID!) { pinIssue(input: {issueId: $id}) { issue { number } } }",
                             "-f", f"id={issue['node_id']}"], capture_output=True, text=True)
    print("pinned" if pinned.returncode == 0 else f"could not pin (pin it by hand once): {pinned.stderr.strip()[:200]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
