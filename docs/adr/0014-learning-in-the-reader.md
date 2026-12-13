# 14. Learning lives in the reader, from a breakdown of each paper

Date: 2026-12-13. Status: accepted. Replaces the **reading path** as Radar's way
to learn from papers on a laptop Radar: the paper page shows the breakdown's key
terms instead (#166). The hosted site, unchanged, keeps its reading path. Spec
#163, issue #164.

## Context

The owner wants Radar to be an easy way to learn from papers: understand one
paper fast, fill gaps in background, and remember it later. The reading path
on the paper page picks foundations from the citation graph, and they often
don't help: the MiniMax Code paper's path starts with a 1979 statistics paper.
It summarises other papers' abstracts and never explains the paper being read.
Since ADR 0012 the owner reads papers in Radar's reader, with the PDF on the
laptop. That is where a paper gets read, so that is where help belongs.

## Decision

- **Each judged paper gets a breakdown**: the problem, the key idea, the method
  as 3-7 plain steps, the results, why it matters for a startup, 3-6 key terms
  (two or three sentences each) and 3 review questions with answers. Later
  issues show it: a side panel in the reader that walks through the method and
  glows each step's passage (#165), key terms on the paper page in place of
  "Read the background first", and review questions on Today.
- **Every step and key term points at the paper**: a page and an exact quote
  of a sentence or caption from it. Each quote is checked against the text of
  its page. A quote that isn't found is dropped, and the step stays without a
  place, so the reader never glows a guess. The check ignores case, spacing,
  punctuation and hyphens, and spells out ligatures ("ﬁ" is "fi"), because the
  PDF's text splits words at line ends and the model writes them whole. A quote
  under 20 letters and digits never counts: it could match almost anywhere. The
  stored quote is the page's own wording, so the reader can find it in PDF.js's
  text layer.
- **The text comes from the PDF on the laptop, read with PDF.js**, page by
  page, and goes to the model as text with page markers (`=== Page 3 ===`), up
  to 160,000 characters (later pages, usually references and appendices, are
  left out). We need each page's text anyway to check quotes, and the reader
  already uses PDF.js, so this adds no library. It keeps the model adapter
  text-only, so `src/judge/` is unchanged, and it works the same for Gemini and
  Claude. The PDF comes from Radar's copy, or is fetched through the polite
  fetcher and kept, exactly as the reader does (ADR 0012).
- **Made once per paper and kept** in a `breakdowns` table (migration 28). A
  paper with a breakdown is never sent to the model again; if two makers finish
  the same paper, the first kept stays.
- **Opening a paper in the reader starts one** if it has none, in the site's
  process, with no time limit. Once the reader is open in the browser it sends
  a POST to `/breakdown/<id>`; rendering the page never starts one, because a
  `<Link prefetch>` renders the page the same way an open does, and would spend
  quota on papers nobody opened. A GET to `/breakdown/<id>` says whether it is
  ready: ready (with the breakdown), making, failed (why, in plain words; the
  next open tries again) or none. A GET never starts one, so polling spends no
  quota.
- **The morning update makes the rest with the quota judging leaves**: last,
  after judging, judging again, embedding and enriching, best scores first (the
  official ranking), at most 25 a run, only in today's industries. It runs only
  if neither judging nor judging again ran out of quota or failed, and it stops
  at the first quota error. Breakdowns are extra, so the step never fails the
  run: a missing key, failures in a row, or anything else ends the step with a
  line saying why, and the run's outcome is the other steps'. Papers left
  without one don't make the run partial.
  `npm run explain:papers -- --limit N [ids]` runs it by hand.
- **The model's answer is checked against a schema** like the judge's: a bad
  answer is asked for once more, then the paper is skipped, and nothing is
  kept. The check is about shape (every field there, the right types, at least
  3 steps, 3 terms and 3 questions, pages as whole numbers), never style: how
  many sentences a term takes is asked for in the prompt, not checked, and a
  list longer than asked is cut to its first items. The first real run refused
  every paper over a one-sentence term. A paper whose answers fail the check 3
  times is left alone by the update, whoever asked for it: the update,
  `explain:papers` and the reader all count (in `breakdown_failures`,
  migration 29); naming it in `explain:papers` or opening it still tries. A
  paper with no PDF or no text is skipped without a call.
- Personal mode only. The hosted site is unchanged.

## Rejected options

- **Send the PDF itself to Gemini.** It reads figures too, but the adapter
  would need file input for one provider only, every page counts as image
  tokens, and we would still need each page's text to check quotes.
- **Keep improving the reading path.** Better picks from the citation graph
  still explain other papers, not this one, and need OpenAlex to know the
  paper first.
- **Make breakdowns only when a paper is opened.** The first open would wait
  on the model; filling them in each morning means most are ready.
- **Make breakdowns before judging again.** Re-judging keeps scores and
  rankings right; breakdowns are extra and take only what is left.
- **Look for a dropped quote on the pages around it.** The page the model gave
  is the claim we check. Searching wider turns a wrong claim into a guess.

## Consequences

- Each breakdown costs one model call (two with a bad answer), about 40,000
  input tokens at most, from the same free-tier quota as judging. At 25 a run,
  the ~400 judged papers take a few weeks of mornings; opened papers go first.
- A paper whose answers fail the check costs the update at most 3 times two
  calls before it stops trying it; failures from the reader or
  `explain:papers` count toward those 3 times.
- `data/pdfs/` grows with every paper the update explains, not only those
  opened: a few megabytes each.
- Breakdowns follow the PDF version Radar keeps. A quote's page is that copy's
  page.
