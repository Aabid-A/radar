# 5. Software-first industries

## Context

Radar is meant to surface papers a small team could turn into a company soon,
for a YC application in early 2027. The first four industries were robotics,
fintech, healthcare and AI tools. Two problems:

- Robotics needs hardware and healthcare needs regulatory approval and long
  hospital sales. Both have high barriers to entry, whatever the paper.
- Volume. The free Gemini tier judges about 1,400 papers a week. The old
  categories brought in over 3,500 (cs.LG and cs.AI alone are past 1,000 each),
  so most papers were never judged, and the newest-first order meant AI
  research crowded out the rest.

Weekly counts from arXiv, early December 2026: cs.CR 318, cs.SE 160, cs.HC 148,
cs.IR 108, cs.MA 66, cs.DB 46, the three q-fin categories about 35 together.

## Decision

Cover four software-first industries:

| Industry | Categories | Papers/week |
|---|---|---|
| AI tools | cs.MA (agents), cs.IR (search, recommendation), cs.HC (human-computer interaction) | ~320 |
| Developer tools | cs.SE (software engineering), cs.DB (databases) | ~205 |
| Security | cs.CR | ~320 |
| Fintech | q-fin.TR, q-fin.CP, q-fin.RM | ~35 |

That is about 880 a week, within the free tier with room for retries.
Robotics and healthcare are dropped. The judge and enrichment only take papers
in today's industries, so papers already stored for a dropped one use no quota
or API calls.

## Consequences

- Briefings already published for robotics or healthcare are no longer served.
  Re-adding an industry brings its pages back.
- Readers who chose a dropped industry are told once: the next Monday email
  says Radar no longer covers it, with a link to pick others (an email with
  only that notice if none of their industries is left), and the account page
  says the same. After the email is sent the dropped industries are removed
  from their choice, so re-adding an industry later does not re-subscribe them.
  Readers who were never sent the notice (unsubscribed, or none of their
  current industries had a briefing yet) keep it stored and would get it back.
  `RETIRED_INDUSTRY_LABELS` keeps the names for the notice.
- cs.LG, cs.AI and cs.CL are left out on purpose: they are mostly research
  papers and would take the whole quota. Practical AI work still shows up
  through cs.IR, cs.MA and cs.HC.
- Fintech stays although licences are a barrier for some of it; the judge's
  barriers score separates trading tools from regulated products.
- To change the list, edit `src/config/industries.ts` and update this record.
