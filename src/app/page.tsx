import Link from "next/link";
import { isPersonal } from "@/config/mode";
import { todayCutoff, todayItems } from "@/rank/today";
import { hasTaste, personalBoost } from "@/rank/similar";
import { newCutoff } from "@/rank/visits";
import { openStoreFromEnv } from "@/store";
import type { RankedItem } from "@/store/types";
import { feedbackOwner } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { FrontPage } from "@/app/components/FrontPage";
import { ItemRow } from "@/app/components/ItemCard";
import { MarkTodayVisit } from "@/app/components/MarkTodayVisit";
import { countLine, emptyLine, formatDay, formatUpdated, parseIndustry, rowFacts, todayFilters } from "./today-view";

export const dynamic = "force-dynamic";

/** The home page: Today in personal mode (ADR 0007), the industry overview in hosted mode. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isPersonal()) return <FrontPage />;
  return <Today industry={parseIndustry((await searchParams).industry)} />;
}

/** Today: what was judged since the reader's last visit, every industry or one, best first, at most 10. */
async function Today({ industry }: { industry: ReturnType<typeof parseIndustry> }) {
  const now = new Date();
  const store = openStoreFromEnv();
  let list: { items: RankedItem[]; newCount: number };
  let firstVisit: boolean;
  let given: Set<string>;
  let latest: string | undefined;
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    // the visit before this view; MarkTodayVisit records this one once the page is shown
    const visit = owner ? await store.getTodayVisit(owner) : undefined;
    firstVisit = newCutoff(visit, now) === undefined;
    const reactions = await loadReactions(store, owner);
    given = reactions.given;
    const candidates = await store.listItems({ judgedAfter: todayCutoff(visit, now) });
    // Ranked for this reader when they have rated papers (ADR 0006).
    const taste = owner ? await store.listTaste(owner) : { liked: [], disliked: [] };
    const boost = hasTaste(taste) ? personalBoost(candidates.map((i) => i.paper), taste) : undefined;
    list = todayItems(candidates, now, { visit, feedback: await store.feedbackTotals(), boost, hidden: reactions.hidden, industry });
    latest = await store.latestJudgedAt();
  } finally {
    await store.close();
  }

  return (
    <main className="today">
      <MarkTodayVisit />
      <header className="today-head">
        <p className="label">{formatDay(now)}</p>
        <h1>Today</h1>
        {list.items.length > 0 && <p className="today-count">{countLine(list.newCount, firstVisit)}</p>}
        {latest && <p className="meta">{formatUpdated(latest, now)}</p>}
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

      {list.items.length > 0 ? (
        <>
          <ol className="today-list">
            {list.items.map((item) => (
              <li key={item.paper.id}>
                <ItemRow item={item} saved={given.has(`${item.paper.id}:save`)} {...rowFacts(item)} />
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
