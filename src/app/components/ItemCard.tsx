import Link from "next/link";
import { react } from "@/app/feedback/actions";
import { authorLine, formatPublished } from "@/app/briefing/format";
import { strengths } from "@/rank/strengths";
import type { RankedItem } from "@/store/types";
import { paperPath } from "@/app/paper/path";
import { Reasons } from "./Reasons";
import { HiddenNotice, NotForMeForm, SaveForm } from "./PaperActions";
import { RowChart } from "./RowChart";
import { AXES, ScoreDots } from "./Scores";

const REACTIONS = [
  ["thumbs_up", "Useful"],
  ["thumbs_down", "Not useful"],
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
      <SaveForm paperId={paperId} saved={given.has(`${paperId}:save`)} />
      <NotForMeForm paperId={paperId} />
    </div>
  );
}

/** A paper the reader hid: just the title (so search still finds it) and Undo. */
function HiddenItem({ item }: { item: RankedItem }) {
  const { paper } = item;
  return (
    <article className="item-hidden">
      <p>
        <a href={paperPath(paper.id)}>{paper.title}</a>
      </p>
      <HiddenNotice paperId={paper.id} />
    </article>
  );
}

/** One paper in a list: title, the judge's one-line reason, scores, and where it comes from. `isNew`: judged since the reader's last visit. */
export function ItemCard({ item, given, hidden, isNew = false }: { item: RankedItem; given: Set<string>; hidden?: Set<string>; isNew?: boolean }) {
  const { paper, judged, repos } = item;
  if (hidden?.has(paper.id)) return <HiddenItem item={item} />;
  const authors = authorLine(paper.authors);
  return (
    <article>
      {isNew && <p className="badge-new">New</p>}
      <h2>
        <a href={paperPath(paper.id)}>{paper.title}</a>
      </h2>
      <p className="summary">{judged.opportunityReason}</p>
      <ul className="scores" aria-label={`Scores out of ${judged.scale}`}>
        {AXES.map(([key, name]) => (
          <li key={key}>
            <span className="score-name">{name}</span>
            <ScoreDots judged={judged} axis={key} />
          </li>
        ))}
      </ul>
      <p className="meta byline">
        {authors && <span className="authors">{authors}</span>}
        <span>
          <time dateTime={paper.publishedAt}>{formatPublished(paper.publishedAt)}</time>
        </span>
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
                  {name}{" "}
                  <span className="muted">
                    {judged[key]} of {judged.scale}
                  </span>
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

/**
 * The light row Today and Explore use: rank, industry, the published date, the title, the judge's one-line reason, a small radar
 * chart with the overall score, which opens the large one (ADR 0009), and Save and Not for me. `industry` and `score` come from
 * rowFacts (app/today-view.ts). `judgedDay` names the earlier day a paper on Today fills in from ("yesterday", "Thursday").
 * A paper marked Not for me just now (`hidden`) keeps its slot: rank, title and Undo.
 */
export function ItemRow({
  item,
  saved,
  hidden = false,
  industry,
  score,
  judgedDay,
}: {
  item: RankedItem;
  saved: boolean;
  hidden?: boolean;
  industry: string;
  score: number;
  judgedDay?: string;
}) {
  const { paper, judged } = item;
  const title = <Link href={paperPath(paper.id)}>{paper.title}</Link>;
  return (
    <article className="row" data-hidden={hidden || undefined}>
      <span className="row-rank" aria-hidden="true">
        {item.rank}
      </span>
      {hidden ? (
        <div className="row-body">
          <p className="row-hidden-title">{title}</p>
          <HiddenNotice paperId={paper.id} className="row-actions row-hidden" />
        </div>
      ) : (
        <div className="row-body row-charted">
          <div className="row-head">
            <p className="row-meta">
              {industry && <span className="label">{industry}</span>}
              <time className="row-date" dateTime={paper.publishedAt}>
                {formatPublished(paper.publishedAt)}
              </time>
              {judgedDay && <span className="row-day">Judged {judgedDay}</span>}
            </p>
            <h2 className="row-title">{title}</h2>
          </div>
          <p className="row-reason">{judged.opportunityReason}</p>
          <RowChart title={paper.title} score={score} strengths={strengths(judged)} />
          <div className="row-actions">
            <SaveForm paperId={paper.id} saved={saved} className="pill-save" />
            <NotForMeForm paperId={paper.id} className="pill-quiet" />
          </div>
        </div>
      )}
    </article>
  );
}
