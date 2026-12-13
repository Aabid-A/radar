import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatPublished } from "@/app/briefing/format";
import { feedbackOwner } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { HiddenNotice, NotForMeForm, SaveForm } from "@/app/components/PaperActions";
import { RadarChart, StrengthReasons } from "@/app/components/RadarChart";
import { AXES, ScoreDots } from "@/app/components/Scores";
import { loadExploreScore } from "@/app/explore/explore-ranking";
import { breakdownMaker } from "@/app/breakdown/maker";
import { loadReadingPath } from "@/app/learn/reading-path";
import { INDUSTRY_LABELS } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { industriesOf } from "@/rank/search";
import { strengths } from "@/rank/strengths";
import { pdfLink } from "@/sources/arxiv/parse";
import { openStoreFromEnv } from "@/store";
import { MAX_NOTE_LENGTH, type Item, type Judged } from "@/store/types";
import { keyTermsView, type KeyTermsView } from "../key-terms";
import { NoteBox } from "../NoteBox";
import { idFromSegments, readPath } from "../path";

export const dynamic = "force-dynamic";

/** The large radar chart with the overall score, beside the judge's four reasons (ADR 0009). */
function ScoreChart({ judged, score }: { judged: Judged; score: number }) {
  const points = strengths(judged);
  return (
    <section aria-labelledby="scores" className="paper-radar">
      <h2 id="scores">Why it ranks here</h2>
      <div className="paper-radar-body">
        <div className="paper-radar-chart">
          <RadarChart strengths={points} />
          <p>
            <strong>{score}</strong> out of 100
          </p>
        </div>
        <StrengthReasons strengths={points} />
      </div>
    </section>
  );
}

/** The four scores as dots with their reasons, on the hosted site. */
function JudgeScores({ judged }: { judged: Judged }) {
  return (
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
  );
}

/** The terms the paper assumes, from its breakdown, each opening the reader where the paper uses it (ADR 0014). */
function KeyTerms({ view }: { view: NonNullable<KeyTermsView> }) {
  return (
    <section aria-labelledby="key-terms">
      <h2 id="key-terms" className="section-title">
        Key terms
      </h2>
      {view.kind === "note" ? (
        <p className="section-note">{view.text}</p>
      ) : (
        <>
          <p className="meta">What the paper assumes you know. Each one opens the PDF where the paper uses it.</p>
          <dl className="paper-terms">
            {view.terms.map((t) => (
              <div key={t.key}>
                <dt>
                  <a href={t.href}>{t.term}</a>
                  {t.page !== null && <span className="meta">Page {t.page}</span>}
                </dt>
                <dd>{t.explanation}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

/**
 * A paper's own page: its radar chart (the four scores as dots on the hosted site) and the judge's reasons, the paper's details,
 * the reader's note, and on a laptop Radar the key terms from its breakdown; the hosted site keeps its reading path.
 */
export default async function PaperPage({ params }: { params: Promise<{ paperId: string[] }> }) {
  // a catch-all, so old-style arXiv ids with a slash ("cs/0501001") reach this page too
  const paperId = idFromSegments((await params).paperId);
  const store = openStoreFromEnv();
  let item: Item | undefined;
  let saved = false;
  let hidden = false;
  let note = "";
  /** The overall score, in personal mode only: the hosted site has no Explore to match. */
  let score: number | undefined;
  /** The key-terms section, in personal mode only: breakdowns are made on the laptop (ADR 0014). */
  let keyTerms: KeyTermsView;
  try {
    await store.migrate();
    [item] = await store.listItems({ paperId });
    if (item) {
      const owner = await feedbackOwner(store, false);
      const reactions = await loadReactions(store, owner);
      saved = reactions.given.has(`${paperId}:save`);
      hidden = reactions.hidden.has(paperId);
      if (owner && saved) note = (await store.listSaved(owner)).find((s) => s.paper.id === paperId)?.note ?? "";
      if (isPersonal()) {
        score = await loadExploreScore(store, owner, reactions, paperId, new Date());
        keyTerms = keyTermsView(
          paperId,
          await store.getBreakdown(paperId),
          breakdownMaker.status(paperId),
          await store.getBreakdownFailures(paperId),
          await store.hasNoPdf(paperId),
        );
      }
    }
  } finally {
    await store.close();
  }

  if (!item) notFound();

  const { paper, judged, repos, citationCount } = item;
  const industries = industriesOf(paper.categories).map((i) => INDUSTRY_LABELS[i]);
  return (
    <main className={score === undefined ? "paper" : "paper paper-charted"}>
      <p className="label">
        {industries.length > 0 && `${industries.join(" · ")} · `}
        <time dateTime={paper.publishedAt}>{formatPublished(paper.publishedAt)}</time>
      </p>
      <h1>{paper.title}</h1>
      <p className="paper-reason">{judged.opportunityReason}</p>

      <div className="paper-actions">
        {hidden ? (
          <HiddenNotice paperId={paper.id} className="paper-hidden" />
        ) : (
          <>
            <SaveForm paperId={paper.id} saved={saved} className="pill-save" />
            <NotForMeForm paperId={paper.id} className="pill-quiet" />
          </>
        )}
        {/* in personal mode the PDF opens in Radar's reader, to mark up; the hosted site links to arXiv */}
        {isPersonal() ? (
          <a className="button" href={readPath(paper.id)}>
            Open PDF
          </a>
        ) : (
          <a className="button" href={pdfLink(paper)} target="_blank" rel="noopener noreferrer">
            Open PDF<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        )}
      </div>

      {/* A note saves the paper, which would quietly undo Not for me; Undo comes first. */}
      {!hidden && <NoteBox paperId={paper.id} initial={note} maxLength={MAX_NOTE_LENGTH} isSaved={saved} />}

      {score === undefined ? <JudgeScores judged={judged} /> : <ScoreChart judged={judged} score={score} />}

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
              {isPersonal() && (
                <>
                  {" · "}
                  <a href={pdfLink(paper)} target="_blank" rel="noopener noreferrer">
                    PDF on arXiv<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                </>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {isPersonal() ? (
        keyTerms && <KeyTerms view={keyTerms} />
      ) : (
        <section aria-labelledby="background">
          <h2 id="background" className="section-title">
            Read the background first
          </h2>
          <p className="meta">The papers this one builds on, foundations first.</p>
          <Suspense fallback={<PathLoading />}>
            <ReadingPathSteps paperId={paper.id} />
          </Suspense>
        </section>
      )}
    </main>
  );
}

/** The hosted site's reading path, streamed in after the rest of the page: the first build takes about half a minute. */
async function ReadingPathSteps({ paperId }: { paperId: string }) {
  const store = openStoreFromEnv();
  let loaded: Awaited<ReturnType<typeof loadReadingPath>>;
  try {
    await store.migrate();
    loaded = await loadReadingPath(store, paperId);
  } finally {
    await store.close();
  }
  if ("message" in loaded) return <p className="section-note">{loaded.message}</p>;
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
    <div className="section-note" aria-busy="true">
      <p>Building the reading path. The first visit writes a summary and questions for each paper, which takes about half a minute.</p>
      <div className="skeleton" />
    </div>
  );
}
