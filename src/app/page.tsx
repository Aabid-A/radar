import Link from "next/link";
import { isPersonal } from "@/config/mode";
import type { Mix } from "@/rank/mix";
import { todayCutoff } from "@/rank/today";
import { readerWeights } from "@/rank/top";
import { hasTaste, personalBoost } from "@/rank/similar";
import { newCutoff } from "@/rank/visits";
import { openStoreFromEnv } from "@/store";
import { feedbackOwner } from "@/app/feedback/owner";
import { readerMix } from "@/app/feedback/mix";
import { loadReactions } from "@/app/feedback/reactions";
import { FrontPage } from "@/app/components/FrontPage";
import { ItemRow } from "@/app/components/ItemCard";
import { MarkTodayVisit } from "@/app/components/MarkTodayVisit";
import { beforeHiding, countLine, hiddenThisVisit, emptyLine, formatDay, parseIndustry, rowFacts, todayFilters, todayList, type TodayRow } from "./today-view";
import { StatusLineText } from "@/app/components/StatusLineText";
import { latestUpdate, statusLine } from "./updated";

export const dynamic = "force-dynamic";

/** The home page: Today in personal mode (ADR 0007), the industry overview in hosted mode. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isPersonal()) return <FrontPage />;
  return <Today query={await searchParams} />;
}

/** Today: what was judged since the reader's last visit, every industry or one, best first, at most 10. */
async function Today({ query }: { query: Record<string, string | string[] | undefined> }) {
  const industry = parseIndustry(query.industry);
  const now = new Date();
  const store = openStoreFromEnv();
  let list: { rows: TodayRow[]; newCount: number };
  let firstVisit: boolean;
  let given: Set<string>;
  let mix: Mix | undefined;
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    // ranked by the reader's stored mix, as Explore is (#94)
    mix = await readerMix(store, owner, "/", query);
    // the visit before this view; MarkTodayVisit records this one once the page is shown
    const visit = owner ? await store.getTodayVisit(owner) : undefined;
    firstVisit = newCutoff(visit, now) === undefined;
    const reactions = await loadReactions(store, owner);
    given = reactions.given;
    const cutoff = todayCutoff(visit, now);
    const candidates = await store.listItems({ judgedAfter: cutoff });
    // hidden during this visit: kept in place with Undo, ranked as before the press
    const hiddenNow = owner ? hiddenThisVisit(await store.listHidden(owner, cutoff), candidates) : new Set<string>();
    const { taste, feedback } = beforeHiding(
      owner ? await store.listTaste(owner) : { liked: [], disliked: [] },
      await store.feedbackTotals(),
      hiddenNow,
      new Set(owner ? await store.thumbsDownSince(owner, cutoff) : []),
      owner !== undefined && "readerId" in owner,
    );
    const boost = hasTaste(taste) ? personalBoost(candidates.map((i) => i.paper), taste) : undefined;
    list = todayList(candidates, now, { visit, feedback, boost, hidden: reactions.hidden, industry, mix }, hiddenNow);
  } finally {
    await store.close();
  }
  const [latest, status] = await Promise.all([latestUpdate(), statusLine()]);

  return (
    <main className="today">
      <MarkTodayVisit />
      <header className="today-head">
        <p className="label">{formatDay(now)}</p>
        <h1>Today</h1>
        {list.newCount > 0 && <p className="today-count">{countLine(list.newCount, firstVisit)}</p>}
        {status && <StatusLineText status={status} />}
      </header>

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
            {list.rows.map(({ item, undo }) => (
              <li key={item.paper.id}>
                <ItemRow item={item} saved={given.has(`${item.paper.id}:save`)} hidden={undo} {...rowFacts(item, readerWeights(mix))} />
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
          <h2 id="today-end">{emptyLine(firstVisit, industry)}</h2>
          <p className="meta">{latest ? "Explore has the best papers from any time." : "No papers are judged yet: run npm run update to fetch some."}</p>
          <Link className="button" href="/explore">
            Explore more papers
          </Link>
        </section>
      )}
    </main>
  );
}
