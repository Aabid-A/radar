# Eval set and eval gate

The eval set is a list of recent papers the owner rated by hand. `npm run eval`
asks the judge to score the same papers and reports how closely the judge
agrees with the owner. The eval gate (`.github/workflows/eval.yml`) runs it on
every pull request that changes `src/judge/`, `src/config/` (where
`JUDGE_CONFIG` holds the judge's model and settings) or `evals/`, so judge
changes can merge without the owner, but only if they don't make the judge
worse.

The judge is scored with the model in `JUDGE_CONFIG.model`
(`src/config/industries.ts`); `GEMINI_MODEL` overrides it on a laptop, and no
workflow sets it.

## Files

- `config.json` (the gate reads main's copy; see below)
  - `runs`: how many times the judge scores the set, per side (default 3).
  - `spreadMultiplier`, `minThreshold`: the allowed drop is
    `max(minThreshold, spreadMultiplier × spread)` (defaults 2 and 1).
  - `maxPapers`: the most papers judged in one run (caps API spend).

  Now set for the Gemini free tier: 1 run of 20 papers per side, so a gated PR
  costs about 40 calls. With one run there is no spread, so the gate uses
  `minThreshold` (5 points) as a fixed allowed drop. With a paid key, go back to
  3 runs, `minThreshold` 1 and a cap of 40.
  - `ratings`: path to the ratings file.
- `to-rate.csv`: the reading list, recent papers to rate (`id,title,abstract,link`),
  made by `npm run eval:sample` from the local store (`DATABASE_URL`, default
  `sqlite:radar.db`). It spreads the papers across the configured industries.
  Running it again rewrites only `to-rate.csv`, and skips papers already in
  `ratings.csv` or `seeds.csv`, so ratings are safe. Keep it: the eval reads
  each rated paper's text from here.
- `ratings.csv`: the owner's ratings, one row per paper, header
  `id,opportunity,difficulty,barriers,why`:
  - `id`: the paper id from `to-rate.csv`.
  - `opportunity`: whole number 1-5. The eval measures the judge against this.
  - `difficulty`: whole number 1-5.
  - `barriers`: whole number 1-5 for regulation, data access and hardware
    (1 none, 5 severe), or blank until rated.
  - `why`: one line saying why (quote it if it has a comma).

  To rate, copy a paper's `id` from `to-rate.csv` into a new row and fill in the
  rest. Rows with id, opportunity, difficulty and why filled in (scores 1-5)
  count as rated; a filled `barriers` must also be 1-5.

  The ratings stay 1-5 although the judge scores 1-10 (ADR 0013). The eval
  compares orders, not numbers (Spearman rank correlation), so the two scales
  don't need to match: a judge whose 1-10 scores put the papers in the owner's
  order gets full marks.
- `seeds.csv`: high-opportunity papers added by hand, so the set has strong
  positives a random sample rarely gives. Header
  `id,title,abstract,link,opportunity,difficulty,barriers,why`; each row carries
  its own text, so a seed needn't be in the store. Seeds join the eval set ahead
  of sampled papers (they survive the `maxPapers` cap). An id may be in
  `ratings.csv` or `seeds.csv`, not both.
- `src/judge/prompts/rubric.md`: the rating rules in words, on the judge's 1-10
  scale. The judge prompt loads it, so changing it goes through the gate.

No rated rows in either file means "no rated papers yet".

## Contract for `npm run eval`

The gate calls `npm run eval` with these environment variables:

| Variable | Meaning |
|---|---|
| `EVAL_SET` | absolute path to the `evals/` directory (load it with `loadEvalSet`) |
| `EVAL_MAX_PAPERS` | judge at most this many papers (`capEvalSet`) |
| `EVAL_RUNS` | score the set this many times |
| `EVAL_OUTPUT` | write the result here as JSON |
| `GEMINI_API_KEY` | Gemini API key (never log or store it) |
| `RADAR_MODEL_PROVIDER` | optional: `claude` scores with Claude instead (key from `ANTHROPIC_API_KEY` or `ant auth login`). The gate doesn't set it yet, so it scores Gemini. |

Run by hand, `npm run eval` also reads `.env.local`, and with Claude it prints the
tokens spent per paper.

Each run scores every paper; `measureRun` in `src/evals/metrics.ts` compares the
judge's opportunity scores with the owner's (Spearman rank correlation, and
top-5 overlap with ties at the cut-off included). Both measure order only, so
the judge's 1-10 scale and the owner's 1-5 ratings compare directly. `summarize` turns the runs
into the output:

```json
{"score": 61.2, "spread": 3.4, "top5": 0.6,
 "runs": [{"spearman": 0.63, "top5": 0.6}, ...], "papers": 31}
```

- `score`: mean Spearman × 100 (-100 to 100; 100 means the same order).
- `spread`: standard deviation of the per-run Spearman × 100.
- `top5`: mean top-5 overlap, 0-1.

Exit non-zero on any error. Same set, same cap, same scale on every run, so
scores are comparable between a PR and main.

## How the gate decides

1. No change under `src/judge/`, `src/config/` or `evals/`: pass, nothing run.
2. No rated papers yet, or the PR's `npm run eval` is still the placeholder
   (ratings landed before the judge): pass with a notice.
3. Score the PR, then main, both on the PR's eval set, `runs` times each.
   Settings come from main's `config.json` when it has them, so a PR can't
   loosen its own gate; a key main lacks comes from the PR.
4. Main still has the placeholder eval script: pass with the PR's score as the
   first baseline. Main's eval fails for any other reason: fail, for the owner
   to look at.
5. Threshold = `max(minThreshold, spreadMultiplier × max(PR spread, main spread))`.
   Fail if `PR score < main score - threshold`. The PR comment shows Spearman,
   top-5 overlap, spread and the threshold for both sides; only Spearman gates.
