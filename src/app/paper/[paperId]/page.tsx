import Link from "next/link";
import { Suspense } from "react";
import { formatPublished } from "@/app/briefing/format";
import { notForMe, save, undoNotForMe } from "@/app/feedback/actions";
import { feedbackOwner } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { AXES, ScoreDots } from "@/app/components/Scores";
import { loadReadingPath } from "@/app/learn/reading-path";
import { INDUSTRY_LABELS } from "@/config/industries";
import { industriesOf } from "@/rank/search";
import { pdfLink } from "@/sources/arxiv/parse";
import { openStoreFromEnv } from "@/store";
import { MAX_NOTE_LENGTH, type Item } from "@/store/types";
import { NoteBox } from "../NoteBox";

export const dynamic = "force-dynamic";

/** A paper's own page: the judge's scores and reasons, the paper's details, the reader's note and its reading path. */
export default async function PaperPage({ params }: { params: Promise<{ paperId: string }> }) {
  const paperId = (await params).paperId;
  const store = openStoreFromEnv();
  let item: Item | undefined;
  let saved = false;
  let hidden = false;
  let note = "";
  try {
    await store.migrate();
    [item] = await store.listItems({ paperId });
    if (item) {
      const owner = await feedbackOwner(store, false);
      const reactions = await loadReactions(store, owner);
      saved = reactions.given.has(`${paperId}:save`);
      hidden = reactions.hidden.has(paperId);
      if (owner && saved) note = (await store.listSaved(owner)).find((s) => s.paper.id === paperId)?.note ?? "";
    }
  } finally {
    await store.close();
  }

  if (!item) {
    return (
      <main className="paper">
        <p className="label">Paper</p>
        <h1>We don&apos;t have that paper</h1>
        <p className="lede">
          It may not be judged yet. Papers are fetched and judged daily. <Link href="/">Back to the list</Link>
        </p>
      </main>
    );
  }

  const { paper, judged, repos, citationCount } = item;
  const industries = industriesOf(paper.categories).map((i) => INDUSTRY_LABELS[i]);
  return (
    <main className="paper">
      <p className="label">
        {industries.length > 0 && `${industries.join(" · ")} · `}
        <time dateTime={paper.publishedAt}>{formatPublished(paper.publishedAt)}</time>
      </p>
      <h1>{paper.title}</h1>
      <p className="paper-reason">{judged.opportunityReason}</p>

      <div className="paper-actions">
        {hidden ? (
          <form action={undoNotForMe} className="paper-hidden">
            <input type="hidden" name="paper" value={paper.id} />
            <span className="meta">Hidden from your lists.</span>
            <button type="submit">Undo</button>
          </form>
        ) : (
          <>
            <form action={save}>
              <input type="hidden" name="paper" value={paper.id} />
              <button type="submit" className="pill-save" aria-pressed={saved}>
                {saved ? "Saved" : "Save"}
              </button>
            </form>
            <form action={notForMe}>
              <input type="hidden" name="paper" value={paper.id} />
              <button type="submit" className="pill-quiet">
                Not for me
              </button>
            </form>
          </>
        )}
        <a className="button" href={pdfLink(paper)} target="_blank" rel="noopener noreferrer">
          Open PDF<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </div>

      <NoteBox paperId={paper.id} initial={note} maxLength={MAX_NOTE_LENGTH} isSaved={saved} />

      <section aria-labelledby="scores">
        <h2 id="scores" className="label paper-section">
          The judge&apos;s scores
        </h2>
        <dl className="paper-scores">
          {AXES.map(([key, name]) => (
            <div key={key}>
              <dt>
                <span>{name}</span>
                <ScoreDots judged={judged} axis={key} />
              </dt>
              <dd>{judged[`${key}Reason`]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="about">
        <h2 id="about" className="label paper-section">
          About the paper
        </h2>
        <dl className="paper-about">
          <div>
            <dt>Authors</dt>
            <dd>{paper.authors.join(", ") || "Not listed"}</dd>
          </div>
          <div>
            <dt>Citations</dt>
            <dd>{citationCount === null ? "Not known yet" : citationCount}</dd>
          </div>
          <div>
            <dt>Code</dt>
            <dd>
              {repos.length === 0 ? (
                "No linked code"
              ) : (
                <ul className="paper-repos">
                  {repos.map((r) => (
                    <li key={r.fullName}>
                      <a href={`https://github.com/${r.fullName}`}>{r.fullName}</a> <span className="meta">{r.stars} stars</span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
          <div>
            <dt>arXiv</dt>
            <dd>
              <a href={paper.absUrl}>{paper.id}</a>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="background">
        <h2 id="background" className="paper-path-title">
          Read the background first
        </h2>
        <p className="meta">The papers this one builds on, foundations first.</p>
        <Suspense fallback={<PathLoading />}>
          <ReadingPathSteps paperId={paper.id} />
        </Suspense>
      </section>
    </main>
  );
}

/** The reading path, streamed in after the rest of the page: the first build takes about half a minute. */
async function ReadingPathSteps({ paperId }: { paperId: string }) {
  const store = openStoreFromEnv();
  let loaded: Awaited<ReturnType<typeof loadReadingPath>>;
  try {
    await store.migrate();
    loaded = await loadReadingPath(store, paperId);
  } finally {
    await store.close();
  }
  if ("message" in loaded) return <p className="paper-path-note">{loaded.message}</p>;
  return (
    <ol className="paper-path">
      {loaded.path.map((s, n) => (
        <li key={s.paperId}>
          <span className="paper-path-n" aria-hidden="true">
            {n + 1}
          </span>
          <div>
            <h3>
              {s.title} <span className="meta">({s.year})</span>
            </h3>
            <p>{s.summary}</p>
            {s.questions.map((q, i) => (
              <details key={i}>
                <summary>{q.question}</summary>
                <p>{q.answer}</p>
              </details>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

function PathLoading() {
  return (
    <div className="paper-path-note" aria-busy="true">
      <p>Building the reading path. The first visit writes a summary and questions for each paper, which takes about half a minute.</p>
      <div className="skeleton" />
    </div>
  );
}
