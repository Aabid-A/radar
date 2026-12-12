import Link from "next/link";
import { INDUSTRY_LABELS } from "@/config/industries";
import { feedbackOwner } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { ItemCard, ItemRow } from "@/app/components/ItemCard";
import { rowFacts } from "@/app/today-view";
import { isPersonal } from "@/config/mode";
import { parseMix, type Mix } from "@/rank/mix";
import { boostRanked } from "@/rank/rank";
import { readerRanked, readerWeights } from "@/rank/top";
import { industriesOf, MIN_WORD_LETTERS, parseQuery, search } from "@/rank/search";
import { hasTaste, personalBoost } from "@/rank/similar";
import { openStoreFromEnv } from "@/store";
import type { RankedItem } from "@/store/types";

export const dynamic = "force-dynamic";

/** Every stored, judged paper in every industry, searched by title and abstract. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim() : "";
  const query = parseQuery(q);

  let results: RankedItem[] = [];
  let total = 0;
  let reactions: Awaited<ReturnType<typeof loadReactions>> = { given: new Set(), hidden: new Set() };
  let mix: Mix | undefined;
  if (query.kind === "ok") {
    const store = openStoreFromEnv();
    try {
      await store.migrate();
      const items = await store.listItems();
      const owner = await feedbackOwner(store, false);
      reactions = await loadReactions(store, owner);
      // personal mode ranks by the reader's stored mix (#94), so the order and dots match Explore
      mix = isPersonal() && owner ? parseMix(await store.getMix(owner)) : undefined;
      // the reader's order of everything (scores and thumbs), then the matches, best first
      const ranked = readerRanked(items, { feedback: await store.feedbackTotals(), mix });
      let found = search(ranked, query, Infinity);
      // personal ranking (ADR 0006) breaks ties between equal matches; only the matches need a boost
      const taste = owner ? await store.listTaste(owner) : { liked: [], disliked: [] };
      if (hasTaste(taste) && found.total > 0) {
        const boost = personalBoost(found.results.map((i) => i.paper), taste);
        found = search(boostRanked(found.results, boost, found.total), query, Infinity);
      }
      total = found.total;
      results = found.results.slice(0, 50);
    } finally {
      await store.close();
    }
  }

  return (
    <main className={isPersonal() ? "today search" : undefined}>
      <header className="page-head">
        <p className="label">Search</p>
        <h1>{query.kind === "ok" ? q : "Search every paper"}</h1>
        <form className="search-form" action="/search" role="search">
          <label htmlFor="search-page-q" className="visually-hidden">
            Search papers
          </label>
          <input id="search-page-q" type="search" name="q" defaultValue={q} placeholder="passkeys, agent evals…" />
          <button type="submit" className="button">
            Search
          </button>
        </form>
        <p className="lede" aria-live="polite">
          {query.kind === "empty" && "Look up a topic across every paper Radar has judged, in every industry, by title and abstract."}
          {query.kind === "short" && `Type a word of at least ${MIN_WORD_LETTERS} letters to search.`}
          {query.kind === "ok" &&
            (total === 0
              ? "No judged paper mentions all of those words. Try fewer or shorter words."
              : `${total} ${total === 1 ? "paper" : "papers"}, best match first${total > results.length ? `; showing the first ${results.length}` : ""}.`)}
          {query.kind !== "empty" && query.ignored.length > 0 && ` Left out: ${query.ignored.join(", ")} (too short).`}
        </p>
      </header>
      {results.length > 0 && isPersonal() && (
        <ol className="today-list">
          {results.map((item, n) => (
            <li key={item.paper.id}>
              {/* Explore's rows (ADR 0007), numbered by match; a hidden paper is still found, with Undo */}
              <ItemRow item={{ ...item, rank: n + 1 }} saved={reactions.given.has(`${item.paper.id}:save`)} hidden={reactions.hidden.has(item.paper.id)} {...rowFacts(item, readerWeights(mix))} />
            </li>
          ))}
        </ol>
      )}
      {results.length > 0 && !isPersonal() && (
        <ol className="items">
          {results.map((item, n) => (
            <li className="item" key={item.paper.id}>
              <span className="rank" aria-hidden="true">
                {n + 1}
              </span>
              <div>
                <p className="result-industry">
                  {industriesOf(item.paper.categories).map((i, k) => (
                    <span key={i}>
                      {k > 0 && " · "}
                      <Link href={`/briefing/${i}`}>{INDUSTRY_LABELS[i]}</Link>
                    </span>
                  ))}
                </p>
                <ItemCard item={item} given={reactions.given} hidden={reactions.hidden} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
