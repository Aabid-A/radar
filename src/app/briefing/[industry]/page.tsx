import Link from "next/link";
import { notFound } from "next/navigation";
import { categoriesFor, INDUSTRY_LABELS, RANK_CONFIG } from "@/config/industries";
import { isIndustry } from "@/rank/rank";
import { parseSince, reachable, SINCE, sinceDate, topList, type Since } from "@/rank/top";
import { parseMix } from "@/rank/mix";
import { parseView } from "@/rank/view";
import { hasTaste, personalBoost } from "@/rank/similar";
import { openStoreFromEnv } from "@/store";
import { feedbackOwner } from "@/app/feedback/owner";
import type { RankedItem } from "@/store/types";
import { DisplaySettings } from "@/app/components/DisplaySettings";
import { ItemCard } from "@/app/components/ItemCard";
import { formatWeek } from "@/app/briefing/format";
import { Briefing } from "./[week]/briefing";

export const dynamic = "force-dynamic";

/**
 * An industry's tab: its top papers by relevance from everything stored, any time by
 * default, with a filter for how far back to look. The weekly briefings (what the Monday
 * email sends) are linked as an archive.
 */
export default async function TopPage({
  params,
  searchParams,
}: {
  params: Promise<{ industry: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { industry } = await params;
  if (!isIndustry(industry)) notFound();
  const query = await searchParams;
  const param = (k: string) => (typeof query[k] === "string" ? query[k] : null);
  const since = parseSince(param("since") ?? undefined);

  const store = openStoreFromEnv();
  let top: { items: RankedItem[]; candidates: RankedItem[] };
  let weeks: string[];
  const given = new Set<string>();
  let personal = false;
  try {
    await store.migrate();
    const items = await store.listItems({ categories: categoriesFor([industry]), since: sinceDate(since) });
    const owner = await feedbackOwner(store, false);
    if (owner) for (const f of await store.listFeedback(owner)) given.add(`${f.paperId}:${f.kind}`);
    // Ranked for this reader when they have rated papers (ADR 0006); everyone else sees the official order.
    const taste = owner ? await store.listTaste(owner) : { liked: [], disliked: [] };
    const rated = hasTaste(taste);
    const feedback = await store.feedbackTotals();
    const view = parseView({ get: param });
    // only papers a boost could bring into the lists need one
    const near = rated ? reachable(items, feedback, view) : new Set<string>();
    const boost = rated ? personalBoost(items.filter((i) => near.has(i.paper.id)).map((i) => i.paper), taste) : undefined;
    // "Ranked for you" only when the ratings moved something
    personal = (boost?.size ?? 0) > 0;
    top = topList(items, RANK_CONFIG.weights, feedback, { mix: parseMix(param("mix")), view, boost });
    weeks = await store.listBriefingWeeks(industry);
  } finally {
    await store.close();
  }
  const name = INDUSTRY_LABELS[industry];

  return (
    <main>
      <header className="page-head">
        <p className="label">Top papers</p>
        <h1>{name}</h1>
        <p className="lede">The papers a small team could build on, most relevant first.</p>
        <nav className="since" aria-label="Published">
          {(Object.keys(SINCE) as Since[]).map((s) => (
            <Link key={s} href={s === "any" ? `/briefing/${industry}` : `/briefing/${industry}?since=${s}`} aria-current={s === since ? "page" : undefined}>
              {SINCE[s].label}
            </Link>
          ))}
        </nav>
      </header>
      {top.items.length > 0 ? (
        <Briefing
          // remount on a new filter, so the list and map start from the new papers
          key={since}
          official={top.items}
          candidates={top.candidates}
          defaults={RANK_CONFIG.weights}
          cards={Object.fromEntries([...top.items, ...top.candidates].map((i) => [i.paper.id, <ItemCard key={i.paper.id} item={i} given={given} />]))}
          settings={<DisplaySettings />}
          live
          personal={personal}
        />
      ) : (
        <div className="notice">
          <h2>No papers yet</h2>
          <p>
            {since === "any"
              ? `No ${name} papers have been judged yet. They appear after the daily run.`
              : `No judged ${name} papers were published in the ${SINCE[since].label.toLowerCase()}.`}{" "}
            {since !== "any" && <Link href={`/briefing/${industry}`}>See any time</Link>}
          </p>
        </div>
      )}
      {weeks.length > 0 && (
        <section className="archive" aria-labelledby="archive-heading">
          <h2 id="archive-heading" className="label">
            Weekly briefings
          </h2>
          <p className="meta">The ten sent in the Monday email, kept as they were sent.</p>
          <ul>
            {weeks.map((w) => (
              <li key={w}>
                <Link href={`/briefing/${industry}/${w}`}>Week of {formatWeek(w)}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
