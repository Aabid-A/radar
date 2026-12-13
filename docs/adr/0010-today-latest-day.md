# 10. Today shows the latest day's papers, not what's new since a visit

Amended by #155: a short day fills from the 7 days before it (see the end).

## Context

ADR 0007 made Today list the items judged since the reader's previous
**visit**, with a gap of 30 minutes starting a new one. An **update run** judges
up to 200 papers once a day, and Today shows 10. So the reader looked once, came
back later the same day and found "Nothing judged since your last visit", with
no way back to the 10 papers (#130).

## Decision

**Today** lists the items judged on the latest day any paper was judged, best
first, at most 10. This replaces ADR 0007's "since the reader's previous visit"
and its 7 days for a first visit. The rest of ADR 0007 stands.

- The day is a calendar day on the laptop's own clock, as the **status line**
  and the **autopilot** use (ADR 0008). Update runs on the same day count
  together.
- The day is worked out across all industries, and then the industry filter
  applies. An industry can be empty on a day another isn't, and Today says so.
- The list stays until papers are judged on a later day. The line under the
  heading names the day: "judged today", "judged yesterday" or "judged 9 December".
- Viewing Today records nothing. Order still follows likes, thumbs and the
  **mix** (ADR 0006), so those can move papers in and out of the 10.
- A paper marked Not for me keeps its slot with Undo for 10 minutes, as in
  Explore. Before, it kept it until the visit ended.

## Rejected options

- **A longer gap between visits.** The list would still empty by itself, at a
  time the reader can't see.
- **The latest update run's papers.** A second run on the same day, started by
  hand, would replace the morning's list.
- **The past 24 hours.** Papers would drop out during the day, and a day
  without an update would leave the page empty.

## Consequences

- Papers below the top 10 leave Today when the next day's are judged, read or
  not. Explore has them.
- A run that judges papers on both sides of midnight splits over two days, and
  Today shows only the later part. The autopilot starts at 06:30, so this takes
  a run started late by hand or at a late wake.
- Hosted mode keeps visits for "new since your last visit". The `visits` table
  and the Today rows already in it stay. No page reads those rows; only
  personal mode's one-time merge of browsers (#94) still copies them.

## Amendment: a short day fills from the days before (#155)

An **update run** cut short by the Gemini quota judged 2 papers one morning,
and Today showed only those 2. Radar looked empty and broken on the first page
a visitor sees.

So when the latest day has fewer than 10 papers (after the industry filter and
hidden papers), the best papers from the 7 days before it fill the rest.

- The latest day's papers come first, in their order. The fill follows, best
  first by the same score and personal ranking as everywhere else, whatever
  day each was judged. A fill paper never sits above one from the latest day.
- A fill row says its day: "Judged yesterday", "Judged Thursday", or a date
  for a day more than a week back. The line under the heading says how many
  fill in: "2 papers judged today, then 8 from earlier days".
- A day with 10 or more papers looks exactly as before. The personal boost of
  the latest day's papers is still worked out among that day's papers alone.
- The 7 days is `FILL_DAYS` beside `TODAY_SIZE` in `src/rank/today.ts`. It
  changes no judging, so it sits outside `src/config/` and the eval gate.
- A re-judge keeps a paper's first judged time (#154), so it doesn't move
  days.

Rejected: filling newest day first, best first within a day. A weak paper from
yesterday then sat above a strong one from three days back, and the list read
as a broken ranking.
