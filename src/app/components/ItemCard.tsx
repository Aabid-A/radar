import { react } from "@/app/feedback/actions";
import { authorLine, formatPublished } from "@/app/briefing/format";
import type { RankedItem } from "@/store/types";
import { Reasons } from "./Reasons";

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

/** One paper in a list: title, the judge's one-line reason, scores, and where it comes from. `isNew`: judged since the reader's last visit. */
export function ItemCard({ item, given, isNew = false }: { item: RankedItem; given: Set<string>; isNew?: boolean }) {
  const { paper, judged, repos } = item;
  const authors = authorLine(paper.authors);
  return (
    <article>
      {isNew && <p className="badge-new">New</p>}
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
