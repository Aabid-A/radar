# Deploy Radar

Radar runs as three parts:

| Part | Where | Config in this repo |
|---|---|---|
| The web app (Next.js) | Vercel | `vercel.json` |
| The database (Postgres) | Neon (any Postgres works) | `src/store/migrations.ts`, applied automatically |
| Scheduled jobs | GitHub Actions | `.github/workflows/pipeline.yml` (daily, plus publish and send on Mondays) |

The scheduled jobs that run today:

One workflow, `pipeline`, runs daily at 06:30 UTC as a chain of jobs. Judge and enrich
both wait for import; publish waits for all three:

```
import ─┬─▶ judge ──┬─▶ publish ─▶ send      (publish and send on Mondays only)
        └─▶ enrich ─┘
```

| Job | What it does |
|---|---|
| `import` | `npm run import:arxiv`: new arXiv papers for the configured industries |
| `judge` | `npm run judge:papers`: scores papers not yet judged (Gemini, up to 200 a run). A paper whose judge call fails is skipped and tried again next run; three failures in a row fail the job |
| `enrich` | `npm run enrich:papers`: citations and linked code |
| `publish` | Mondays: `npm run publish:briefings` for last week |
| `send` | Mondays: `npm run send:monday` |

A failed import stops judge and enrich; a failed judge doesn't stop enrich. `publish`
runs whatever the daily jobs did: last week's papers were
judged on earlier days, so Monday's briefings still go out, and the run shows red.
`send` runs only if `publish` succeeded. To run it by hand, open **Actions >
pipeline > Run workflow**; tick **publish** to also publish and send.

The judge calls Gemini for every new paper, on the free tier (the owner's choice in
[#41](https://github.com/Aabid-A/radar/issues/41)). When the daily quota runs out the
judge stops cleanly: the job stays green, the log says how many papers wait, and the
next day's run carries on with them. Any other judge error skips that paper, which is
tried again next run; three errors in a row fail the run.

Scores went from 1-5 to 1-10 in ADR 0013. The laptop's daily update judges stored
papers again on the new scale; this pipeline doesn't. Papers still on 1-5 rank and
show correctly, and `npm run rejudge:papers` with the production `DATABASE_URL`
judges up to 200 of them again, one Gemini call each.

`digest.yml` and the `factory-*` workflows run the agent workflow, not Radar, and
need no deploy secrets.

The app creates its own tables on first request, so there is no migration step.
SQLite does not work on Vercel; production needs a Postgres `DATABASE_URL`.

## Accounts to create

1. **GitHub**: already exists. The scheduled jobs run in this repo's Actions.
2. **Neon** (https://neon.tech, free tier): create a project and a database.
   Copy the connection string (`postgres://...?sslmode=require`) from the dashboard.
3. **Vercel** (https://vercel.com, free Hobby tier): sign in with GitHub.
4. **Resend** (https://resend.com, free tier): for the sign-in and Monday emails.
   Create an API key, and verify a sending domain to get an `EMAIL_FROM` address.
5. **Google AI Studio** (https://aistudio.google.com/apikey): create a Gemini API key.

## Secrets

| Name | Where to get it | Used by |
|---|---|---|
| `DATABASE_URL` | Neon connection string | Vercel, GitHub Actions |
| `AUTH_SECRET` | `openssl rand -base64 32`; keep it, changing it signs everyone out | Vercel, GitHub Actions |
| `EMAIL_API_KEY` | Resend API key | Vercel, GitHub Actions |
| `EMAIL_FROM` | An address on your verified Resend domain, e.g. `Radar <hello@your-domain>` | Vercel, GitHub Actions |
| `APP_URL` | The live address, no trailing slash (e.g. `https://radar.vercel.app`) | Vercel, GitHub Actions |
| `GEMINI_API_KEY` | Google AI Studio | GitHub Actions: the `judge` job and the eval gate (`eval.yml`) |

Never commit these. The waitlist page needs only `DATABASE_URL`.

## Steps

1. Create the Neon database and copy `DATABASE_URL`.
2. In Vercel choose **Add New > Project**, import `Aabid-A/radar`. The framework
   and commands come from `vercel.json`. Under **Environment Variables** add every
   secret above marked Vercel. Deploy.
3. Set `APP_URL` to the Vercel address (or your own domain), then redeploy.
4. In GitHub open **Settings > Secrets and variables > Actions** and add every
   secret marked GitHub Actions.
5. Run the **pipeline** workflow once from the Actions tab (Run workflow) to fill the
   database with judged papers.
6. Open `<APP_URL>/waitlist`, submit an email, and check that the page says you are on the list.
7. Read the list: `psql "$DATABASE_URL" -c "select email, created_at from waitlist order by created_at"`.

## Dry run without accounts

```
npm run build                                # the build needs no secrets
npm test                                     # includes the waitlist tests
```

## Costs and limits

Free tiers cover early use. Gemini and Resend are the only parts that bill by use.
