# 6. Thumbs and saves rank new papers for each reader, by word overlap

## Context

Thumbs added to one paper's score, summed over all readers. Each briefing is
mostly new papers, so a thumb never changed what a reader saw next (#42). For
ratings to matter, they have to carry over to papers the reader hasn't seen.

## Decision

Each reader's ratings shape their own ranking. Other readers keep the official
one.

- **Taste.** The papers a reader gave a thumbs-up or saved are liked. Their
  thumbs-down papers are disliked. A thumbs-down beats a save of the same paper.
- **Similarity is word overlap.** We build TF-IDF vectors over title (counted
  twice) and abstract, using words and neighbouring word pairs, and compare
  them by cosine similarity. It runs locally (`src/rank/similar.ts`): no API
  calls, it is deterministic, and it stays on the free Gemini tier.
- **Boost.** A paper gains `personalWeight` (3, one step of opportunity)
  times its similarity to the closest liked paper. It loses the same for the
  closest disliked paper. Similarity at or below `similarityFloor` (0.1) counts
  as 0, so unrelated papers don't move. Both values are in `RANK_CONFIG`.
- **Where.** The Monday email ranks each reader's briefing (its 10 items plus
  candidates) with the boost, and says so. On the top list the official order
  becomes the reader's own ("Ranked for you"), for any reader with ratings,
  signed in or not. Custom mixes stay pure weights. Published briefings on the
  site stay as they were published.

## Consequences

- Rating a paper re-ranks the reader's list at once: the page revalidates after
  every reaction.
- Word overlap misses papers that say the same thing in other words. Gemini
  embeddings would catch more, but cost one API call per paper. Swapping is
  contained to `similar.ts` and a stored vector per paper.
- The email can only reach the briefing's 30 frozen items. The top list draws
  on every stored paper.
- A boost moves a paper at most `personalWeight` either way, so the top list
  scores only papers within 2 x `personalWeight` of a list's last place (about
  a third of them). IDF is taken over those papers. At 5,000 papers per industry
  that costs about 0.4 s per page view for a reader with ratings (measured).
  Readers without ratings pay nothing. Past that, cache term counts per paper.
- A rated paper is as similar as can be to itself, so it gains or loses the full
  boost too, on top of the shared thumb count.
- At the official point, a reader with ratings sees their own order. The
  "Official" preset and the rank-move badges compare against that order.
- The tokenizer reads Latin letters only. Papers in other scripts get no boost.
