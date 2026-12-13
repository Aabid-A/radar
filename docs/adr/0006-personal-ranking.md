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
  A save the reader marked dropped is neither (a thumbs-up on it still counts).
- **Similarity is word overlap.** We build TF-IDF vectors over title (counted
  twice) and abstract, using words and neighbouring word pairs, and compare
  them by cosine similarity. It runs locally (`src/rank/similar.ts`): no API
  calls, it is deterministic, and it stays on the free Gemini tier.
- **Boost.** A paper gains `personalWeight` (6, two steps of opportunity; it
  was 3 until the owner asked for a stronger pull)
  times its similarity to the closest liked paper. It loses the same for the
  closest disliked paper. Similarity at or below `similarityFloor` (0.1) counts
  as 0, so unrelated papers don't move. Both values are in `RANK_CONFIG`.
- **No lift for what the reader already has.** A liked paper gains nothing
  from liked papers: not from its own thumbs-up or save, and not from another
  liked paper (#136). The reader already has it, and the boost is there to
  bring up new papers like it. A disliked paper still loses the full boost
  from its own thumbs-down, and a liked paper can still be pushed down by a
  disliked one.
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
  scores only papers within 2 x `personalWeight` of a list's last place. IDF is
  taken over those papers. At weight 6 that is nearly every paper: measured
  0.27 s at 1,000 papers per industry and 1.45 s at 5,000, per page view for a
  reader with ratings. Readers without ratings pay nothing. At about 300 new
  papers a week per industry, caching term counts per paper is needed within a
  few months.
- A disliked paper is as similar as can be to itself, so it loses the full
  boost too, on top of the shared thumb count. A liked paper used to gain the
  full boost the same way, which kept papers the reader had saved at the top of
  their lists in place of new ones (#136). Now the personal boost gives a
  liked paper nothing but pushes from disliked papers. In a personal Radar,
  which has no shared thumb count, saving an unrated paper leaves its score as
  it was. Saving a paper that had a thumbs-down replaces the thumbs-down, so
  the paper loses its own push down and its score rises.
- Not for me replaces a paper's thumbs-up with a thumbs-down, and a
  thumbs-down beats a save, so the press makes a liked paper disliked. While
  Undo shows, a saved paper counts as liked again, so it and the papers like it
  keep their slots. A dropped save counts too: Save always adds a thumbs-up,
  and a dropped save stays liked through it. That is wrong only for a hosted
  reader who took that thumbs-up back after dropping the save. A paper liked
  by a thumbs-up alone, with no save, leaves no trace once the press replaces
  the thumb, so it is not counted as liked again while Undo shows, and the
  papers like it can move. That gap was there before #136 and is still open.
- At the official point, a reader with ratings sees their own order. The
  "Official" preset and the rank-move badges compare against that order.
- The tokenizer reads Latin letters only. Papers in other scripts get no boost.
