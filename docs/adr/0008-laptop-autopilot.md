# 8. Laptop autopilot: a daily update that runs itself

Date: 2026-12-12. Status: accepted.

## Context

Radar only got new papers when the owner remembered `npm run update`, and the
site only ran while a terminal was open with `npm run radar`. On the iPad it was
often stale or not there. Nothing said whether today's update had run, failed or
never started, and new code had to be pulled and rebuilt by hand (spec #108).

## Decision

One command, `npm run schedule`, turns on an **autopilot** on the owner's Mac.
Every morning around 06:30 an **update run** pulls new code when that is safe,
imports, judges and enriches new papers, and rebuilds and restarts the site if
the code changed. The site is always on, on localhost only, so the iPad reaches
it through Tailscale.

- **Two user launchd agents.** One keeps the site up (the existing
  `npm run radar` path, started at login, restarted if it crashes). One runs
  the update. Both live in the user's own LaunchAgents, need no admin rights,
  and have fixed labels (`local.radar.site`, `local.radar.update`). `schedule`
  writes them with the absolute paths of the repository, Node and npm, so
  launchd's bare environment is no problem; running it again rewrites them.
- **06:30 with a "due" rule.** The update agent fires at 06:30 and also at login
  and load. A guard inside the run asks whether it is due: no successful run
  since the most recent 06:30 that has passed. A calendar fire, a wake and a
  login all ask the same question, so a closed lid costs nothing and a week
  away gives one run, not seven.
- **Pull only as a fast-forward on a clean `main`.** On another branch, with
  local changes, with a diverged `main` or offline, the pull is skipped and
  the reason is noted. A skip is not a failure. The run never merges or
  rebases.
- **Build to the side, then swap.** A rebuild happens only if the code changed.
  It is made in a separate build folder and swapped in only when it succeeds,
  then the site agent is restarted. A failed build keeps the old site running
  and is recorded as a failure.
- **Notifications on failure only,** through the Mac's own notification
  command. It names the failed step and points to the log.
- **A run record and a 14-run log.** Every run, scheduled or manual, writes one
  **run record** (times, outcome ok, partial or failed, pull result, the
  update's summary lines, build result). Its full output goes to a log file
  under `data/logs/`; the latest 14 are kept. The record lives with the data so
  the site can read it. One **status line**, built by one pure function from
  the run record and the clock, shows on Today and in the personal-mode footer.
- **Personal mode only.** `schedule` refuses in hosted mode, and hosted jobs do
  not change. The run takes one lock, shared with a manual `npm run update`.

## Options considered

- **cron.** Skips a run when the Mac is asleep at 06:30 and has no login
  trigger, so catch-up would need extra machinery. It also gives no keep-alive
  for the site.
- **A system daemon (LaunchDaemon).** Needs admin rights, runs outside the
  owner's login session and environment, and is more to undo. Nothing here
  needs to run before login.
- **A pull that merges, rebases or force-resets.** It could touch work in
  progress. A fast-forward on a clean `main` cannot.
- **Building in place.** A failed build would leave the site broken. Building
  to the side costs a folder and a swap.
- **Notifying on success, or a daily digest.** Notifications would stop being
  meaningful. Success shows on the status line instead.
- **Keeping every log.** Logs would grow without bound. 14 covers two weeks.

## Consequences

- A Mac that was shut down at 06:30 runs the update at the next login, not at
  06:30. The status line says "overdue" if it still has not run.
- The swap depends on how Next sets the build folder at build time. The
  implementation must confirm it with a real build and restart before
  claiming it.
- A pull can bring new migrations. The site and the update both run `migrate`
  on start, as `npm run radar` already does.
- Running anywhere other than this Mac (a server, a container) is out of scope
  and would need a new ADR. Hosted mode's jobs are unchanged (ADR 0002).
- Today's status line replaces the old "Updated ..." line taken from the
  latest judged paper (ADR 0007).
