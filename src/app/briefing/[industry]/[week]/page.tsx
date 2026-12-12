import Link from "next/link";
import { notFound } from "next/navigation";
import { INDUSTRY_LABELS, RANK_CONFIG } from "@/config/industries";
import { isIndustry, isWeek } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";
import { feedbackOwner } from "@/app/feedback/owner";
import type { RankedItem } from "@/store/types";
import { DisplaySettings } from "@/app/components/DisplaySettings";
import { Briefing } from "./briefing";
import { formatWeek } from "@/app/briefing/format";
import { ItemCard } from "@/app/components/ItemCard";

export const dynamic = "force-dynamic";

export default async function BriefingPage({ params }: { params: Promise<{ industry: string; week: string }> }) {
  const { industry, week } = await params;
  if (!isIndustry(industry) || !isWeek(week)) notFound();

  const store = openStoreFromEnv();
  let items: RankedItem[] | undefined;
  let candidates: RankedItem[] = [];
  let weeks: string[];
  const given = new Set<string>();
  let hidden = new Set<string>();
  try {
    await store.migrate();
    const briefing = await store.getBriefing(industry, week);
    items = briefing?.items;
    candidates = briefing?.candidates ?? [];
    weeks = await store.listBriefingWeeks(industry);
    const owner = await feedbackOwner(store, false);
    if (owner) for (const f of await store.listFeedback(owner)) given.add(`${f.paperId}:${f.kind}`);
    if (owner) hidden = new Set(await store.listHidden(owner));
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
        <p className="label">Weekly briefing · {formatWeek(week)}</p>
        <h1>{INDUSTRY_LABELS[industry]}</h1>
        <p className="lede">
          The ten papers sent in the Monday email for the week of {formatWeek(week)}, kept as they were sent.{" "}
          <Link href={`/briefing/${industry}`}>See the top papers of any date</Link>
        </p>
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
          cards={Object.fromEntries([...items, ...candidates].map((i) => [i.paper.id, <ItemCard key={i.paper.id} item={i} given={given} hidden={hidden} />]))}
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
