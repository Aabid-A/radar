# 4. A briefing freezes 30 candidates, not only its top 10

## Context

A published briefing is frozen: re-scoring or new enrichment never changes it,
so a reader who comes back sees what was sent. Readers now get their own score
weights (#32). If a briefing froze only its top 10, custom weights could only
reorder those 10, and a paper an easy-build reader would want could never
appear.

## Decision

Publishing a briefing freezes its top 30 items by the default weights: the
official top 10 plus the next 20 **candidates**. The official view shows the
top 10 and never changes. A reader's own weights pick a top 10 from the 30,
shown as "Your ranking" with a way back to the official one. Weights are kept
in the browser until accounts exist, then on the account.

Update (mix pad): the reader now picks weights with one point on a pad, their
**mix**, instead of four sliders. The way back is the "Official" preset, which
sits where the default weights are and shows the published top 10 unchanged.
The mix is kept in the link (`?mix=x,y`) and the browser.

## Consequences

- A briefing stores three times the items. At 30 small JSON items a week per
  industry, that is negligible.
- Custom rankings can only reach papers the default weights put in the top 30.
  A reader whose taste is far from the default may still miss papers; raising
  the candidate count is a config change, not a schema change.
- Briefings published before this change have no candidates; custom weights
  re-rank their 10 items only.
