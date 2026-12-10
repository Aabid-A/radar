import Link from "next/link";
import { notFound } from "next/navigation";
import { INDUSTRY_LABELS, RANK_CONFIG } from "@/config/industries";
import { isIndustry, isWeek } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";
import { react } from "@/app/feedback/actions";
import { feedbackOwner } from "@/app/feedback/owner";
import type { RankedItem } from "@/store/types";
import { Reasons } from "@/app/components/Reasons";
import { DisplaySettings } from "@/app/components/DisplaySettings";
import { Briefing } from "./briefing";
import { authorLine } from "@/app/briefing/format";

export const dynamic = "force-dynamic";

const AXES = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial potential"],
  ["difficulty", "Build difficulty"],
  ["barriers", "Barriers"],
] as const;

const REACTIONS = [
  ["thumbs_up", "Useful"],
  ["thumbs_down", "Not useful"],
  ["save", "Save"],
] as const;

function Reactions({ paperId, given }: { paperId: string; given: Set<string> }) {
  return (
    <div className="reactions">
      {REACTIONS.map(([kind, label]) => (
        <form key={kind} action={react}>
          <input type="hidden" name="paper" value={paperId} />
          <input type="hidden" name="kind" value={kind} />
          <button type="submit" aria-pressed={given.has(`${paperId}:${kind}`)}>
            {label}
          </button>
        </form>
      ))}
    </div>
  );
}

function ItemCard({ item, given }: { item: RankedItem; given: Set<string> }) {
  const { paper, judged, repos } = item;
  return (
      <article>
        <h2>
          <a href={paper.absUrl}>{paper.title}</a>
        </h2>
        <p className="meta">
          <span className="authors">{authorLine(paper.authors)}</span>
          {item.citationCount !== null ? <span className="citations">{`${authorLine(paper.authors) ? ", " : ""}${item.citationCount} citations`}</span> : ""}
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
        <ul className="scores" aria-label="Scores out of 5">
          {AXES.map(([key, name]) => (
            <li key={key}>
              <span>{name}</span>
              <span className="score-value">
                <span className="dots" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n} className="dot" data-filled={n <= judged[key]} />
                  ))}
                </span>
                {judged[key]} of 5
              </span>
            </li>
          ))}
        </ul>
        <div className="item-foot">
          <Reasons>
            <dl>
              {AXES.map(([key, name]) => (
                <div key={key}>
                  <dt>{name}</dt>
                  <dd>{judged[`${key}Reason`]}</dd>
                </div>
              ))}
            </dl>
          </Reasons>
          <Reactions paperId={paper.id} given={given} />
        </div>
      </article>
  );
}

export default async function BriefingPage({ params }: { params: Promise<{ industry: string; week: string }> }) {
  const { industry, week } = await params;
  if (!isIndustry(industry) || !isWeek(week)) notFound();

  const store = openStoreFromEnv();
  let items: RankedItem[] | undefined;
  let candidates: RankedItem[] = [];
  let weeks: string[];
  const given = new Set<string>();
  try {
    await store.migrate();
    const briefing = await store.getBriefing(industry, week);
    items = briefing?.items;
    candidates = briefing?.candidates ?? [];
    weeks = await store.listBriefingWeeks(industry);
    const owner = await feedbackOwner(store, false);
    if (owner) for (const f of await store.listFeedback(owner)) given.add(`${f.paperId}:${f.kind}`);
  } finally {
    await store.close();
  }

  return (
    <main className="wide">
      <p className="label">
        <Link href="/">Radar</Link> / {INDUSTRY_LABELS[industry]} / <Link href="/feedback">Saved</Link>
      </p>
      <h1>Week of {week}</h1>
      <p className="lede">The best papers for {INDUSTRY_LABELS[industry]} this week, with the judge&apos;s reasons.</p>
      {items ? (
        <Briefing
          official={items}
          candidates={candidates}
          defaults={RANK_CONFIG.weights}
          cards={Object.fromEntries([...items, ...candidates].map((i) => [i.paper.id, <ItemCard key={i.paper.id} item={i} given={given} />]))}
          aside={
            <>
              {weeks.length > 1 && (
                <nav className="side-section" aria-labelledby="weeks-heading">
                  <h2 id="weeks-heading" className="label">
                    Other weeks
                  </h2>
                  <ul className="weeks">
                    {weeks.map((w) => (
                      <li key={w}>{w === week ? <span aria-current="page">{w}</span> : <Link href={`/briefing/${industry}/${w}`}>{w}</Link>}</li>
                    ))}
                  </ul>
                </nav>
              )}
              <DisplaySettings />
            </>
          }
        />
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
