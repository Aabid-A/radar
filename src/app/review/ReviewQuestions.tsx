import Link from "next/link";
import type { DueReview } from "@/learn/review";
import { paperPath } from "../paper/path";
import { review } from "./actions";

/**
 * Today's review questions, above the list. Each shows its question; tapping it shows the answer, the paper it
 * comes from, and Got it / Missed it. Nothing due: nothing is drawn.
 */
export function ReviewQuestions({ reviews }: { reviews: readonly DueReview[] }) {
  if (reviews.length === 0) return null;
  return (
    <section className="review" aria-labelledby="review-head">
      <h2 id="review-head" className="label">
        Review · from papers you read
      </h2>
      <ol className="review-list">
        {reviews.map((r) => (
          <li key={`${r.paperId}:${r.question}`}>
            <details className="review-item">
              <summary>
                <span className="review-question">{r.text}</span>
                <span className="review-cue">Show answer</span>
              </summary>
              <div className="review-answer">
                <p>{r.answer}</p>
                <p className="meta">
                  From <Link href={paperPath(r.paperId)}>{r.title}</Link>
                </p>
                <form action={review} className="review-actions">
                  <input type="hidden" name="paper" value={r.paperId} />
                  <input type="hidden" name="question" value={r.question} />
                  <button type="submit" name="result" value="got">
                    Got it
                  </button>
                  <button type="submit" name="result" value="missed">
                    Missed it
                  </button>
                </form>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
