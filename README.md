# Radar

Radar: a weekly research briefing for builders.

You pick the industries you care about. Each week Radar takes the newest
papers (arXiv first, plus citation data from OpenAlex or Semantic Scholar and
any linked GitHub code), and an LLM judge ranks them by what is newly possible,
commercial potential and build difficulty, with its reasons stated. Any item
can become a "get up to speed" reading path built from its citations, with
summaries and check questions.

## Run it on your laptop

Radar can run just for you, on your own machine: no accounts, no emails, your
ratings and saves kept in a local file. Needs Node 22 and a free Gemini API key
from https://aistudio.google.com/apikey.

```bash
npm ci
cp .env.example .env.local   # put your key on the GEMINI_API_KEY line
npm run update               # fetch, judge and enrich new papers
npm run radar                # open http://localhost:3000
```

- Your data lives in `data/radar.db` (git-ignored). Set `DATABASE_URL` in
  `.env.local` to keep it somewhere else.
- `npm run update` judges at the free tier's pace, about 8 papers a minute, and
  at most 200 a run. If the daily quota or the network runs out, it says how far
  it got; the next run picks up the rest. Run it once a day, or let the
  autopilot do it (below).
- `npm run radar` builds the site the first time and whenever the code or
  `RADAR_MODE` changed, then serves it. If the new code doesn't build, it serves
  the last build that worked. Builds live in `.radar/` (git-ignored). Set `PORT` to use another port.
- It runs in personal mode (`RADAR_MODE=personal`), which hides sign-up, the
  waitlist and the Monday email. Set `RADAR_MODE=hosted` in `.env.local` to see
  them. In personal mode every browser and device is the same reader. The first
  personal run merges the browsers' earlier saves, notes and ratings into that
  reader, once: anything a browser saves while the same database runs in hosted
  mode later stays with that browser.

### Let Radar run itself (autopilot)

On a Mac, one command keeps the site on and updates it every morning:

```bash
npm run schedule             # turn it on; run it again after moving the folder or changing Node
npm run schedule -- status   # is it on, how did the last update end, does the site answer
npm run schedule -- off      # turn it off
```

- The site starts when you log in and restarts if it stops. Stop any
  `npm run radar` you started by hand first: both use the same port. To use
  another port, set `PORT` in `.env.local` and run `npm run schedule` again.
- If an update is due when you turn it on, one starts right away.
- The update runs at 06:30, or when the Mac next wakes or you log in, at most
  once a day unless it fails. It first pulls new code if the folder is on `main`
  with no local changes. A notification appears only when an update fails.
- When the code changed, the update ends by building the site in a separate folder
  and restarting it on the new build. If the new code doesn't build, the old site
  keeps running, you get a notification, and the next update tries again.
- macOS may ask whether `node` can access your files. Allow it, or the autopilot
  can't read a Radar folder inside Documents or Desktop.
- It needs no admin rights: it is two files in `~/Library/LaunchAgents`,
  `local.radar.site.plist` and `local.radar.update.plist`.

Each update's output is in `data/logs/` (the latest 14). macOS also keeps
what both jobs print in `~/Library/Logs/Radar/`: look there when the site doesn't
answer or an update never started. The update cuts those files back when they pass 1 MB.

`status` and the line under Today's heading describe the last update:

| Line on Today | In `status` | Meaning |
|---|---|---|
| Updated today at 06:31 | ok | Everything worked. |
| Updated today at 06:31 · 446 papers still to judge, up to 200 per update | partial | It worked, but papers are left to judge: an update judges at most 200, fewer if Gemini's limit is reached first. |
| Today's update failed at 06:31: ... | failed | A step failed. The reason follows, and the log has the rest. |
| Last updated 2 days ago | the last update's date | An update is due and hasn't run. |

### Judging with Claude instead of Gemini

Gemini's free tier judges about 200 papers a day. To judge every paper without
waiting, Radar can use Claude Haiku on the pay-as-you-go Claude API instead:
about $0.001 a paper, a few dollars a month. It needs a Claude Console account
with credit, which is separate from a claude.ai plan.

1. Sign in once with `ant auth login`, or put an API key from the Console on the
   `ANTHROPIC_API_KEY` line of `.env.local`. Set a monthly spend limit in the
   Console if you want a hard cap.
2. Set `RADAR_MODEL_PROVIDER=claude` in `.env.local`.
3. Run `npm run update` as usual. Reading paths use the same provider.

To compare the two on your own ratings before switching (this spends credit on
both):

```bash
RADAR_MODEL_PROVIDER=gemini EVAL_SET=evals EVAL_MAX_PAPERS=40 EVAL_RUNS=3 EVAL_OUTPUT=/tmp/gemini.json npm run eval
RADAR_MODEL_PROVIDER=claude EVAL_SET=evals EVAL_MAX_PAPERS=40 EVAL_RUNS=3 EVAL_OUTPUT=/tmp/claude.json npm run eval
```

Each prints its score and provider (a value set on the command line wins over
`.env.local`); the Claude run also prints the tokens spent per paper.

## Use it on your iPad

Radar runs on your Mac. Tailscale can serve it to your iPad over a private
connection, with no change to how Radar listens (it stays on localhost) and no
login to add.

1. Install Tailscale on the Mac and on the iPad, and sign in to the same
   Tailscale account on both.
2. With Radar running (`npm run radar`), run `tailscale serve --bg 3000` on the
   Mac. Use your `PORT` instead of 3000 if you changed it. It prints an
   `https://<your-mac>.<your-tailnet>.ts.net` address.
3. Open that address in Safari on the iPad.
4. Tap Share, then Add to Home Screen. Radar opens from the Home Screen without
   Safari's address bar.
5. To turn it off, run `tailscale serve --https=443 off` on the Mac.

Keep the Mac awake and on power while you want to use it: Radar stops when the
Mac sleeps. Saves and notes live on the Mac.

It stays private because only devices signed in to your Tailscale account can
open the address. Never run `tailscale funnel`: it puts Radar on the public
internet.

## Stack

TypeScript on Node 22 (ESM, strict), Next.js (App Router), vitest, Postgres
(SQLite is fine locally), and the Gemini API for judging and summaries. Why:
[docs/adr/0001-stack.md](docs/adr/0001-stack.md) and
[docs/adr/0003-gemini.md](docs/adr/0003-gemini.md). Words used in the code:
[GLOSSARY.md](GLOSSARY.md).

## Setup

Needs Node 22.

```bash
npm ci
cp .env.example .env.local   # fill in GEMINI_API_KEY and DATABASE_URL
npm run dev                  # http://localhost:3000
```

| Command | What it does |
|---|---|
| `scripts/check.sh` | The one check: whitespace, install, lint, typecheck, tests. Runs in CI and before every push. |
| `npm test` | vitest |
| `npm run eval` | Scores the judge against the hand-rated eval set ([evals/README.md](evals/README.md)). Costs API credits. |

## How work happens

All work follows [AGENTS.md](AGENTS.md), the code factory: one issue, one
branch, one PR, checks and a review loop before merge. The roadmap lives in
GitHub issues. Agents can build it unattended; see below.

## Running the factory

The factory loop runs in GitHub Actions
([docs/adr/0002-autonomy.md](docs/adr/0002-autonomy.md)):
`factory-dispatch` picks the next unblocked issues, `factory-worker` runs one
agent per issue, `eval` guards judge changes, and `digest` keeps a pinned
"Factory digest" issue with what merged, what needs you and what is running.

Once, from a machine where `gh` is logged in as the owner, with the
[code factory](https://github.com/Aabid-A/code-factory) checked out:

```bash
<code-factory>/github/setup.sh Aabid-A/radar
```

That turns on squash and auto-merge, creates the labels and adds the "factory:
protect main" ruleset. Do this before turning the loop on: auto-merge relies on
the ruleset's required checks.

Repository secrets (Settings > Secrets and variables > Actions > Secrets):

| Secret | What it is | Where to get it |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Lets workers run Claude Code on your Claude subscription. | Run `claude setup-token` locally. |
| `FACTORY_GH_TOKEN` | Lets workers push branches, open PRs and label issues (the built-in token can't start other workflows). | Fine-grained token for `Aabid-A/radar` only, with read/write on Contents, Issues, Pull requests and Workflows: GitHub > Settings > Developer settings > Fine-grained tokens. |
| `GEMINI_API_KEY` | Gemini API key for the app's judge and summaries, and the eval gate. | Google AI Studio > Get API key (aistudio.google.com/apikey). |
| `DATABASE_URL` | Postgres connection string for the daily import and the app. | Neon (or any Postgres) > Connect. |

Repository variables (same page, Variables tab):

| Variable | Value | Meaning |
|---|---|---|
| `FACTORY_AGENTS` | `on` | Turns the loop on. Anything else turns it off. |
| `FACTORY_MAX_WORKERS` | `1` | Workers at once. |
| `FACTORY_MAX_BUDGET_USD` | e.g. `5` | Spend cap per worker run (default 5). |

Then start it with `gh workflow run factory-dispatch`. To stop it, set
`FACTORY_AGENTS` to `off`.

What still needs you: PRs touching the factory's rules (paths in
`.github/CODEOWNERS`), checking `human-verified` issues after their PR merges
(the eval set's ratings, the look of a new page, accounts and credentials), and
anything the digest lists as parked or needs-human. Agents merge everything
else once checks, the eval gate and review pass.
