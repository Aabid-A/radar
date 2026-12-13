# 13. Scores from 1 to 10, with each paper's scale recorded

Date: 2026-12-13. Status: accepted. Replaces the 1-5 **scores** the judge gave
since it was built, and the "6 minus the score" in ADR 0009.

## Context

On 1-5, opportunity and commercial moved together (0.88 on 60 stored papers),
and many papers shared all four scores. So Tune ranking barely changed the
list: the pad's points shared 7.3 of Official's top 10 on average. A trial
(PR #138) judged the same papers with a 1-10 **rubric** that scores commercial
on its own. Opportunity and commercial correlated 0.14, half as many papers
shared all four scores, the pad's points shared 4.4 of Official's top 10, and
on the 20 rated papers it matched the owner's ratings at least as well (0.94
against 0.91). The owner decided to switch (#147).

## Decision

- **The judge scores 1-10** with the trial's prompt and rubric, which now are
  the live ones. The check accepts whole numbers from 1 to 10 only.
- **Each stored score records its scale**, 5 or 10. Rows stored before this are
  5. Briefings published before it hold no scale and are read as 5.
- **Ranking puts every score on the 1-10 range first**, moving 1-5 linearly so 1
  stays 1 and 5 becomes 10 (a 4 of 5 counts as 7.75). The combined score, the
  **overall score**, the pad, limits, search ties and Today all go through it.
  Thumbs and the personal boost were stretched by the same 9/4 (0.5 to 1.125,
  6 to 13.5), so a store still all on 1-5 ranks and scores exactly as before.
- **Readers see the judge's own number and scale.** The **radar chart**'s
  labels say "of 5" or "of 10", and easy to build and low barriers are the
  scale plus 1 minus the score (11 minus it on 1-10). The hosted dots show five
  or ten dots.
- **The chart draws with ranking's mapping** (#157). Each point sits where its
  score lands on 1-10, as ranking puts it: a 4 of 5 at 7.75 of 10, a 1 on
  either scale at a tenth of the way out, the top of either scale on the edge.
  Drawing a share of the scale instead (4 of 5 where 8 of 10 is) made a 3 of 5
  and a 6 of 10 look the same while they ranked apart (5.5 against 6). Now two
  papers drawn the same rank the same.
- **A stored scale is 5 or 10, nothing else** (#157). A paper with any other
  value, in a row or a briefing, is skipped and logged, not read as 1-5, which
  would rank it silently wrong; the rest of the list still shows. A briefing
  published before scales were recorded has none, and is 5.
- **Stored papers are judged again**, newest first. `npm run rejudge:papers`
  does one run, and each **update run** does one after judging new papers:
  `JUDGE_CONFIG.maxRejudgePerRun` (200) papers, one model call each. It skips
  the step when new papers used up the quota. New scores replace the old ones
  in one write and keep the time the paper was first judged, so Today doesn't
  fill with old papers. A failed call keeps the old scores.
- **The owner's eval ratings stay 1-5.** The **eval gate** compares orders
  (Spearman), so the judge's scale doesn't change it.

## Rejected options

- **Map 1-10 scores down to 1-5.** It throws away the finer scores that make
  Tune ranking work.
- **Rank old and new papers as they are until all are judged again.** A 4 of 5
  would rank like a 4 of 10 for about two days, and the reader couldn't tell.
- **Drop the old scores and judge everything again before showing anything.**
  Radar would be empty, or half empty, for the two days the free quota needs.

## Consequences

- For about two days, about 400 papers judged on 1-5 sit beside new ones on
  1-10. They rank fairly against each other, but a 1-5 paper's scores are
  coarser, so ties among old papers stay until they are judged again.
- The limits on the hosted briefing page stay levels from 1 to 5, as links and
  saved views carry them. A 1-10 score is compared on the same range. Their
  labels speak the briefing's scale (#157): "4 of 5" while every paper in it is
  on 1-5, else the highest 1-10 score each level keeps ("7 of 10" for level 4,
  which keeps up to 7.75).
- Papers outside today's industries aren't judged again. They keep 1-5 scores
  and still rank correctly.
