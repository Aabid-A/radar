import Link from "next/link";
import { categoriesFor, RANK_CONFIG } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { embeddingAdapter } from "@/judge/model";
import { searchBy, type SearchBy } from "@/rank/meaning-search";
import { parseQuery, searchItems, type Query } from "@/rank/search";
import { sinceDate, topList } from "@/rank/top";
import { openStoreFromEnv } from "@/store";
import type { Item } from "@/store/types";
import { readerMix } from "@/app/feedback/mix";
import { feedbackOwner } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { FrontPage } from "@/app/components/FrontPage";
import { ItemRow } from "@/app/components/ItemCard";
import { parseIndustry, rowFacts, todayFilters, type TodayRow } from "@/app/today-view";
import {
  exploreCount,
  exploreEmpty,
  exploreHref,
  keptFields,
  MAX_ROWS,
  moreHref,
  PAGE_SIZE,
  parseExploreQ,
  parseExploreSince,
  parseLimit,
  searchCount,
  searchEmpty,
  searchHint,
  searchRows,
  timeFilters,
  weightsOf,
  wordsBecauseLine,
  type ExploreState,
} from "./explore-view";
import { exploreRanking, loadListReader } from "./explore-ranking";
import { TuneRanking } from "./TuneRanking";

export const dynamic = "force-dynamic";

/** Explore in personal mode (ADR 0007); the hosted site keeps the industry overview here. */
export default async function ExplorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isPersonal()) return <FrontPage />;
  const query = await searchParams;
  const links = { q: parseExploreQ(query.q), industry: parseIndustry(query.industry), since: parseExploreSince(query.since), limit: parseLimit(query.limit) };
  return <Explore query={query} links={links} />;
}

/**
 * The top list from every stored paper: industry and time filters, search, and the reader's mix. The mix
 * is the stored one, the same on every device (#94), so `links` (the filters for this page's own links)
 * carry none; a `?mix=` link becomes the stored mix.
 */
async function Explore({ query, links }: { query: Record<string, string | string[] | undefined>; links: ExploreState }) {
  const now = new Date();
  // a search (the old /search page, now here) lists the matches within the filters instead of the top list
  const search: Query = parseQuery(links.q);
  const store = openStoreFromEnv();
  let state = links;
  let list: { rows: TodayRow[]; total: number; close?: number };
  let given: Set<string>;
  let pool: Item[];
  let personal = false;
  let by: SearchBy | undefined;
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    state = { ...links, mix: await readerMix(store, owner, "/explore", query) };
    const items = await store.listItems({ categories: state.industry ? categoriesFor([state.industry]) : undefined, since: sinceDate(state.since, now) });
    const reactions = await loadReactions(store, owner);
    given = reactions.given;
    const reader = await loadListReader(store, owner, reactions, state.mix, now);
    const ranking = exploreRanking(items, reader, state.limit);
    const { taste, feedback } = reader;
    const { boost } = ranking;
    personal = (boost?.size ?? 0) > 0;
    if (search.kind === "ok") {
      // by meaning when Gemini answers in time (one call), else by words; ranked by the stored mix, like the
      // top list, so ties and scores agree
      by = await searchBy(links.q!, embeddingAdapter(), store, items.map((i) => i.paper.id));
      const found = searchItems(items, search, { feedback, mix: state.mix }, taste, by.by === "meaning" ? by.meaning : undefined);
      list = { rows: searchRows(found.results, reactions.hidden, state.limit), total: found.total, close: found.close };
    } else if (search.kind === "short") {
      list = { rows: [], total: 0 };
    } else {
      list = { rows: ranking.rows.slice(0, state.limit), total: ranking.total };
    }
    // the mix map's papers: the top at the reader's mix and at points across the pad, without hidden ones
    const unhidden = ranking.visible.filter((i) => !reader.hiddenNow.has(i.paper.id));
    const top = topList(unhidden, RANK_CONFIG.weights, feedback, { mix: state.mix, boost });
    pool = [...top.items, ...top.candidates].map(({ paper, judged, citationCount }) => ({
      paper: { ...paper, abstract: "", authors: [] },
      judged,
      citationCount,
      repos: [],
    }));
  } finally {
    await store.close();
  }
  const weights = weightsOf(state.mix);
  const mode = by?.by ?? "words";
  const more = moreHref(links, list.total);
  const first = list.rows.find((r) => !r.undo)?.item;

  return (
    <main className="today explore">
      <header className="today-head">
        <p className="label">Best papers</p>
        <h1>Explore</h1>
        <p className="today-count">
          {search.kind === "empty" ? (
            exploreCount(list.total, state.since, state.industry, personal)
          ) : (
            <>
              {search.kind === "ok" ? searchCount(list.total, links.q ?? "", search, state.since, state.industry, mode, list.close) : searchEmpty(search, state.since, state.industry)}{" "}
              <Link href={exploreHref({ ...links, q: undefined, limit: PAGE_SIZE })}>Clear search</Link>
            </>
          )}
        </p>
        {by?.by === "words" && <p className="meta">{wordsBecauseLine(by.because)}</p>}
      </header>

      <form className="explore-search" action="/explore" role="search">
        <Keep state={links} without="q" />
        <label htmlFor="explore-q" className="visually-hidden">
          Search all papers
        </label>
        <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input id="explore-q" type="search" name="q" defaultValue={links.q} placeholder="Search all papers" />
      </form>

      <form className="today-filters" action="/explore" method="get">
        <Keep state={links} without="industry" />
        <div role="group" aria-label="Industry">
          {todayFilters(state.industry).map((f) => (
            <button key={f.label} type="submit" name={f.value ? "industry" : undefined} value={f.value} aria-pressed={f.pressed} className="chip">
              {f.label}
            </button>
          ))}
        </div>
      </form>

      <div className="explore-bar">
        <form action="/explore" method="get">
          <Keep state={links} without="since" />
          <div role="group" aria-label="Time" className="time-filters">
            {timeFilters(state.since).map((f) => (
              <button key={f.label} type="submit" name={f.value ? "since" : undefined} value={f.value} aria-pressed={f.pressed} className="time-filter">
                {f.label}
              </button>
            ))}
          </div>
        </form>
        <TuneRanking pool={pool} defaults={RANK_CONFIG.weights} storedMix={state.mix ?? null} firstId={first?.paper.id} first={first?.paper.title} searching={search.kind !== "empty"} />
      </div>

      {list.rows.length > 0 ? (
        <>
          <ol className="today-list">
            {list.rows.map(({ item, undo }) => (
              <li key={item.paper.id}>
                <ItemRow item={item} saved={given.has(`${item.paper.id}:save`)} hidden={undo} {...rowFacts(item, weights)} />
              </li>
            ))}
          </ol>
          <div className="explore-more">
            {more ? (
              <Link className="button" href={more} scroll={false}>
                Show {PAGE_SIZE} more
              </Link>
            ) : (
              list.total > list.rows.length && <p className="meta">Explore shows the first {MAX_ROWS}. Narrow the filters or search to find the rest.</p>
            )}
          </div>
        </>
      ) : search.kind === "short" ? null : (
        <section className="today-end" aria-labelledby="explore-empty">
          <h2 id="explore-empty">{search.kind === "ok" ? searchEmpty(search, state.since, state.industry, mode) : exploreEmpty(state.since, state.industry)}</h2>
          {state.since !== "any" ? (
            <>
              <p className="meta">Older papers are under All time.</p>
              <Link className="button" href={exploreHref({ ...links, since: "any", limit: PAGE_SIZE })}>
                See all time
              </Link>
            </>
          ) : search.kind === "ok" ? (
            <p className="meta">{searchHint(mode)}</p>
          ) : (
            <p className="meta">Papers appear here after the next update: run npm run update to fetch some.</p>
          )}
        </section>
      )}
    </main>
  );
}

/** Hidden fields that keep the search and the other filter when a filter button is pressed, and the filters when a search is sent. */
function Keep({ state, without }: { state: ExploreState; without: "industry" | "since" | "q" }) {
  return (
    <>
      {keptFields(state, without).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}
