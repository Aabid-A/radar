# 9. A radar chart and a score out of 100 on each row

Scores went from 1-5 to 1-10 in ADR 0013: the turned-around points are now 11
minus the score, and a paper still on 1-5 is drawn as a share of its scale.

## Context

ADR 0007 gave each row one five-dot **overall score** and kept the four
**scores** for the paper page, because rows with four dot scales were slow to
scan. Five dots turned out to say too little. They squash four scores into one,
so a row can't show why a paper ranks where it does, and many neighbouring rows
show the same dots (#128).

## Decision

This replaces the five-dot overall score in ADR 0007's "Lighter rows" and the
four dot scales on its paper page. The rest of ADR 0007 stands.

- **Each row on Today and Explore shows a small radar chart** with the overall
  score under it. Pressing it opens a large chart in the row, with the four
  values and the judge's **reasons**. The paper page always shows the large one.
- **Four points, more is always better:** Opportunity, Commercial, Easy to
  build and Low barriers, named as on the **mix** pad. The last two are
  difficulty and **barriers** turned around (6 minus the score), so a bigger
  shape is a better paper. Their reasons argue about the judge's own score, so
  that score stands beside them: "Easy to build 4 of 5 (difficulty 2 of 5)".
- **The overall score runs from 0 to 100.** It is still the combined score that
  orders the list (mix, thumbs and **personal ranking**, ADR 0006), scaled
  against the range the weights allow. Thumbs and the boost can push past that
  range, which shows as 0 or 100.
- **The paper page shows the score the paper has in Explore** with no filters
  (all industries, all time), worked out by the same function.
- **Scope: personal mode.** Hosted pages keep their dots.

## Rejected options

- **Keep the dots and add a number.** It separates papers, but still doesn't
  show why one ranks above another.
- **Four dot scales on each row again.** ADR 0007 removed them for being slow
  to scan. One shape reads at a glance.
- **Chart difficulty and barriers as the judge scores them.** A good paper would
  then have a lopsided shape, and bigger would not mean better.

## Consequences

- The shape shows the judge's scores only. The overall score also counts the
  mix and the reader's ratings, so two papers with one shape can differ.
- Search lists the best match first, so there a lower row can show a higher
  score. Scores follow the order among equally good matches.
- The personal boost compares the papers in a list with each other (ADR 0006),
  so in Today, a filtered Explore or a search the same paper can show a
  slightly different score. "Show 20 more" compares more papers too. The paper
  page uses the first page of Explore that reaches the paper, so a much longer
  page can differ from it by a point.
- The paper page now ranks every stored paper on each view, as Explore does.
