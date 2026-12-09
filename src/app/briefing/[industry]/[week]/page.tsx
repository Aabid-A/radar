import Link from "next/link";
import { notFound } from "next/navigation";
import { INDUSTRY_LABELS } from "@/config/industries";
import { isIndustry, isWeek } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";
import type { RankedItem } from "@/store/types";

export const dynamic = "force-dynamic";

const AXES = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial potential"],
  ["difficulty", "Build difficulty"],
  ["barriers", "Barriers"],
] as const;

function ItemCard({ item }: { item: RankedItem }) {
  const { paper, judged, repos } = item;
  return (
    <li className="item">
      <span className="rank" aria-hidden="true">{item.rank}</span>
      <article>
        <h2>
          <a href={paper.absUrl}>{paper.title}</a>
        </h2>
        <p className="meta">
          {paper.authors.slice(0, 3).join(", ")}
          {paper.authors.length > 3 ? " and others" : ""}
          {item.citationCount !== null ? `, ${item.citationCount} citations` : ""}
        </p>
        {repos.length > 0 && (
          <p className="meta">
            Code:{" "}
            {repos.map((r, n) => (
              <span key={r.fullName}>
                {n > 0 && ", "}
                <a href={`https://github.com/${r.fullName}`}>{r.fullName}</a> ({r.stars} stars)
              </span>
            ))}
          </p>
        )}
        <dl className="scores">
          {AXES.map(([key, name]) => (
            <div key={key}>
              <dt>
                <span>{name}</span>
                <span>{judged[key]} of 5</span>
              </dt>
              <dd>{judged[`${key}Reason`]}</dd>
            </div>
          ))}
        </dl>
      </article>
    </li>
  );
}

export default async function BriefingPage({ params }: { params: Promise<{ industry: string; week: string }> }) {
  const { industry, week } = await params;
  if (!isIndustry(industry) || !isWeek(week)) notFound();

  const store = openStoreFromEnv();
  let items: RankedItem[] | undefined;
  let weeks: string[];
  try {
    await store.migrate();
    items = (await store.getBriefing(industry, week))?.items;
    weeks = await store.listBriefingWeeks(industry);
  } finally {
    await store.close();
  }

  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / {INDUSTRY_LABELS[industry]}
      </p>
      <h1>Week of {week}</h1>
      <p className="lede">The best papers for {INDUSTRY_LABELS[industry]} this week, with the judge&apos;s reasons.</p>
      {weeks.length > 1 && (
        <nav aria-label="Other weeks">
          <ul className="weeks">
            {weeks.map((w) => (
              <li key={w}>{w === week ? <span aria-current="page">{w}</span> : <Link href={`/briefing/${industry}/${w}`}>{w}</Link>}</li>
            ))}
          </ul>
        </nav>
      )}
      {items ? (
        <ol className="items">{items.map((i) => <ItemCard key={i.paper.id} item={i} />)}</ol>
      ) : (
        <div className="notice">
          <h2>No briefing for this week</h2>
          <p>
            Nothing was published for {INDUSTRY_LABELS[industry]} in the week of {week}.
            {weeks[0] ? <> Try <Link href={`/briefing/${industry}/${weeks[0]}`}>the week of {weeks[0]}</Link>.</> : " Check back after the next Monday run."}
          </p>
        </div>
      )}
    </main>
  );
}
