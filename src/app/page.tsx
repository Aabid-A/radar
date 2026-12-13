import Link from "next/link";
import { isPersonal } from "@/config/mode";
import type { Mix } from "@/rank/mix";
import { readerWeights } from "@/rank/top";
import { openStoreFromEnv } from "@/store";
import { feedbackOwner } from "@/app/feedback/owner";
import { readerMix } from "@/app/feedback/mix";
import { loadReactions } from "@/app/feedback/reactions";
import { FrontPage } from "@/app/components/FrontPage";
import { ItemRow } from "@/app/components/ItemCard";
import { loadToday } from "./today-ranking";
import { countLine, emptyLine, formatDay, hasCount, parseIndustry, rowFacts, todayFilters, type TodayList } from "./today-view";
import { StatusLineText } from "@/app/components/StatusLineText";
import { statusLine } from "./updated";
import { loadDueReviews, type DueReview } from "@/learn/review";
import { ReviewQuestions } from "./review/ReviewQuestions";

export const dynamic = "force-dynamic";

/** The home page: Today in personal mode (ADR 0007), the industry overview in hosted mode. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isPersonal()) return <FrontPage />;
  return <Today query={await searchParams} />;
}

/** Today: what was judged on the latest day with any judging, filled from the days before when it is short (ADR 0010), every industry or one, at most 10. */
async function Today({ query }: { query: Record<string, string | string[] | undefined> }) {
  const industry = parseIndustry(query.industry);
  const now = new Date();
  const store = openStoreFromEnv();
  let list: TodayList;
  let given: Set<string>;
  let mix: Mix | undefined;
  let reviews: DueReview[];
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    // ranked by the reader's stored mix, as Explore is (#94)
    mix = await readerMix(store, owner, "/", query);
    const reactions = await loadReactions(store, owner);
    given = reactions.given;
    list = await loadToday(store, owner, reactions, { industry, mix }, now);
    // personal mode only, so the hosted site runs no extra queries
    reviews = isPersonal() && owner ? await loadDueReviews(store, owner, now) : [];
  } finally {
    await store.close();
  }
  const status = await statusLine();

  return (
    <main className="today">
      <header className="today-head">
        <p className="label">{formatDay(now)}</p>
        <h1>Today</h1>
        {list.day && hasCount(list) && <p className="today-count">{countLine(list, list.day, industry)}</p>}
        {status && <StatusLineText status={status} />}
      </header>

      <ReviewQuestions reviews={reviews} />

      <form className="today-filters" action="/" method="get">
        <div role="group" aria-label="Industry">
          {todayFilters(industry).map((f) => (
            <button key={f.label} type="submit" name={f.value ? "industry" : undefined} value={f.value} aria-pressed={f.pressed} className="chip">
              {f.label}
            </button>
          ))}
        </div>
      </form>

      {list.rows.length > 0 ? (
        <>
          <ol className="today-list">
            {list.rows.map(({ item, undo, day }) => (
              <li key={item.paper.id}>
                <ItemRow item={item} saved={given.has(`${item.paper.id}:save`)} hidden={undo} judgedDay={day} {...rowFacts(item, readerWeights(mix))} />
              </li>
            ))}
          </ol>
          <section className="today-end" aria-labelledby="today-end">
            <h2 id="today-end">You&apos;re caught up</h2>
            <p className="meta">New papers appear here after the next update.</p>
            <Link className="button" href="/explore">
              Explore more papers
            </Link>
          </section>
        </>
      ) : (
        <section className="today-end" aria-labelledby="today-end">
          <h2 id="today-end">{emptyLine(list, industry)}</h2>
          <p className="meta">{list.day ? "Explore has the best papers from any time." : "No papers are judged yet: run npm run update to fetch some."}</p>
          <Link className="button" href="/explore">
            Explore more papers
          </Link>
        </section>
      )}
    </main>
  );
}
