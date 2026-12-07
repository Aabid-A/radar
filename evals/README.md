# Eval set and eval gate

The eval set is a list of recent papers the owner rated by hand. `npm run eval`
asks the judge to score the same papers and reports how closely the judge
agrees with the owner. The eval gate (`.github/workflows/eval.yml`) runs it on
every pull request that changes `src/judge/` or `evals/`, so judge changes can
merge without the owner, but only if they don't make the judge worse.

## Files

- `config.json`
  - `threshold`: how many points the PR's score may fall below main's before
    the gate fails (default 2).
  - `maxPapers`: the most papers judged in one eval run (caps API spend).
  - `ratings`: path to the rated eval set.
- `to-rate.csv`: 30 recent papers to rate (`id,title,abstract,link`), made by
  `npm run eval:sample` from the local store (`DATABASE_URL`, default
  `sqlite:radar.db`). It spreads the papers across the configured industries.
  Running it again rewrites only `to-rate.csv`, never `ratings.csv`, and skips
  papers already rated, so ratings are safe.
- `ratings.csv`: the owner's ratings, one row per paper, header
  `id,opportunity,difficulty,why`:
  - `id`: the paper id from `to-rate.csv`.
  - `opportunity`: whole number 1-5.
  - `difficulty`: whole number 1-5.
  - `why`: one line saying why (quote it if it has a comma).

  To rate, copy a paper's `id` from `to-rate.csv` into a new row and fill in the
  rest. Only rows with all four filled in (scores 1-5) count as rated; the eval
  gate counts those. No rated rows means "no rated papers yet".

## Contract for `npm run eval`

The gate calls `npm run eval` with these environment variables:

| Variable | Meaning |
|---|---|
| `EVAL_SET` | absolute path to the ratings file to score against |
| `EVAL_MAX_PAPERS` | judge at most this many papers |
| `EVAL_OUTPUT` | write the result here as JSON |
| `GEMINI_API_KEY` | Gemini API key (never log or store it) |

It writes `{"score": <number 0-100>, "papers": <count judged>}` to
`EVAL_OUTPUT`, where `score` is agreement with the owner's ratings (100 means
full agreement), and exits non-zero on any error. Same set, same cap, same
scale on every run, so scores are comparable between a PR and main.

## How the gate decides

1. No change under `src/judge/` or `evals/`: pass, nothing run.
2. No rated papers yet, or the PR's `npm run eval` is still the placeholder
   (ratings landed before the judge): pass with a notice.
3. Score the PR, then main, both on the PR's eval set. `threshold` and
   `maxPapers` come from main's `config.json` when it has one, so a PR can't
   loosen its own gate.
4. Main still has the placeholder eval script: pass with the PR's score as the
   first baseline. Main's eval fails for any other reason: fail, for the owner
   to look at.
5. Fail if `PR score < main score - threshold`. Both scores go in a PR comment.
