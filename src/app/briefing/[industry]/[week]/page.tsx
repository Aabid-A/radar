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
import { authorLine, formatWeek } from "@/app/briefing/format";

export const dynamic = "force-dynamic";

const AXES = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial"],
  ["difficulty", "Difficulty"],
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
  const authors = authorLine(paper.authors);
  return (
    <article>
      <h2>
        <a href={paper.absUrl}>{paper.title}</a>
      </h2>
      <p className="summary">{judged.opportunityReason}</p>
      <ul className="scores" aria-label="Scores out of 5">
        {AXES.map(([key, name]) => (
          <li key={key}>
            <span className="score-name">{name}</span>
            <span className="dots" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className="dot" data-filled={n <= judged[key]} />
              ))}
            </span>
            <span className="visually-hidden">{judged[key]} of 5</span>
          </li>
        ))}
      </ul>
      <p className="meta byline">
        {authors && <span className="authors">{authors}</span>}
        {item.citationCount !== null && <span>{item.citationCount} citations</span>}
        {repos.slice(0, 2).map((r) => (
          <span key={r.fullName}>
            <a href={`https://github.com/${r.fullName}`}>{r.fullName}</a> ({r.stars} stars)
          </span>
        ))}
        {repos.length > 2 && <span>{repos.length - 2} more {repos.length === 3 ? "repo" : "repos"}</span>}
      </p>
      <div className="item-foot">
        <Reasons>
          <dl>
            {AXES.map(([key, name]) => (
              <div key={key}>
                <dt>
                  {name} <span className="muted">{judged[key]} of 5</span>
                </dt>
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

  const at = weeks.indexOf(week);
  const newer = at > 0 ? weeks[at - 1] : undefined;
  // a week with no briefing gets no older/newer links: the notice already links the latest week
  const older = at >= 0 ? weeks[at + 1] : undefined;

  return (
    <main>
      <header className="page-head">
        <p className="label">Week of {formatWeek(week)}</p>
        <h1>{INDUSTRY_LABELS[industry]}</h1>
        <p className="lede">The papers a small team could build on this week, best first.</p>
        {(older || newer) && (
          <nav className="week-nav" aria-label="Other weeks">
            {older ? <Link href={`/briefing/${industry}/${older}`}>← Week of {formatWeek(older)}</Link> : <span />}
            {newer && <Link href={`/briefing/${industry}/${newer}`}>Week of {formatWeek(newer)} →</Link>}
          </nav>
        )}
      </header>
      {items ? (
        <Briefing
          official={items}
          candidates={candidates}
          defaults={RANK_CONFIG.weights}
          cards={Object.fromEntries([...items, ...candidates].map((i) => [i.paper.id, <ItemCard key={i.paper.id} item={i} given={given} />]))}
          settings={<DisplaySettings />}
        />
      ) : (
        <div className="notice">
          <h2>No briefing for this week</h2>
          <p>
            Nothing was published for {INDUSTRY_LABELS[industry]} in the week of {formatWeek(week)}.
            {weeks[0] ? <> See <Link href={`/briefing/${industry}/${weeks[0]}`}>the latest briefing</Link>.</> : " The first one comes out after the next Monday run."}
          </p>
        </div>
      )}
    </main>
  );
}
