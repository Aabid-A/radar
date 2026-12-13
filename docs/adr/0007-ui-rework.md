# 7. One daily list as home, three places, and a dark look

## Context

Radar had the right data but was hard to use each day. Nothing said where to
start or what was new. "New since your last visit" was split across four
industry pages. Each row carried four dot scales, a byline, citations, code
links and three buttons, so a list was slow to scan. The front page, four
industry pages, Search, Learn and Saved felt like separate pieces, and the look
was plain (spec #82).

## Decision

Personal mode is rebuilt around one daily job: catching up on what's new.

- **Today is the home page** (`/`). It lists the items judged since the
  reader's previous **visit**, from every industry, best first, at most 10. It
  ends with "You're caught up" and a link to Explore. On a first visit it shows
  the best of the past 7 days. Today's visit is kept per reader; in personal
  mode every device is the same reader (#94).
  ADR 0010 replaces which items Today lists: those judged on the latest day,
  with no visits. The rest of this point stands.
- **Three places: Today, Explore, Saved.** Explore holds the **top list** with
  industry and time filters, **search**, and Tune ranking (the **mix** pad and
  **mix map**, in a panel). Saved keeps its Building and Exploring groups,
  restyled.
  Search on Explore, and the header's box (over all time), rank by meaning
  since #141: papers whose **meaning vector** is close enough to the query's,
  closest first, then judged papers without a vector yet, by words. When
  Gemini can't answer, search goes by words and says so in one line
  (ADR 0011). The hosted `/search` page still goes by words.
- **A page per paper.** It shows the four **scores** with their **reasons**,
  the paper's details, and its **reading path**. The Learn pages are folded
  into it. Old industry, search and learn URLs redirect, keeping their filters
  and query.
- **Lighter rows.** Industry, one five-dot **overall score**, the paper's
  published date, title, the judge's one-line **reason**, and two actions: Save
  and Not for me. The date was added later (#126): updates also judge older
  papers, so a paper new to Today isn't always newly published. Save is a save
  plus a thumbs-up. Not for me is a thumbs-down plus a **hidden item**,
  kept per reader (in personal mode every device is the same reader, #94) and
  still findable through search. Feedback storage does not change.
  ADR 0009 replaces the five dots with a radar chart and a score out of 100.
- **Today and Explore follow the reader's personal ranking** (ADR 0006) and
  current mix. The overall score is the combined score under those weights,
  scaled to 1-5, so dots and order agree.
- **Cinematic dark, style mode B.** Near-black ground, Space Grotesk display
  type, Inter body text, JetBrains Mono labels, one amber accent. Every page
  reads colour, type and spacing from the design tokens. Mockups are on the
  design canvas: https://claude.ai/artifact/TogFrwxyMAA1b8JLdqUysG
- **Scope: personal mode.** Hosted mode keeps its current pages (sign-up,
  waitlist, account, Monday email), wearing the new tokens.

## Rejected options

- **A home page per industry.** It splits "what's new" four ways, so the reader
  has to check four places. One list across industries is the point.
- **Keep all the current pages and only restyle.** A new coat of paint leaves
  the pieces disconnected and the rows heavy. The rework is about the flow.
- **Style mode A, quiet light.** It was mocked up beside B. The owner chose B.

## Consequences

- Later work should not bring back per-industry home pages, a separate Learn
  area, or four-scale rows without a new ADR.
- Dark mode needs care with contrast: muted text and amber must stay at least
  4.5:1 on the near-black ground. `/design-review` checks this.
- Hidden items and Today visits are stored per reader, so in personal mode they
  follow the reader across all devices (#94). Today no longer uses visits
  (ADR 0010).
- A light theme or toggle, and the daily scheduled update and run record, are
  out of scope here.
