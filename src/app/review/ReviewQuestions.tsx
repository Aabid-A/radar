"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { DueReview } from "@/learn/review";
import { paperPath } from "../paper/path";
import { ackLine } from "./ack";
import { review } from "./actions";

/**
 * Today's review questions, above the list. Each shows its question; tapping it shows the answer, the paper it
 * comes from, and Got it / Missed it. After an answer a quiet line says when the question comes back, or why the
 * answer wasn't kept; it stays after the last question goes. Nothing due and nothing answered: nothing is drawn.
 */
export function ReviewQuestions({ reviews }: { reviews: readonly DueReview[] }) {
  const [ack, answer, pending] = useActionState(review, null);
  if (reviews.length === 0 && !ack) return null;
  return (
    <section className="review" aria-labelledby="review-head">
      <h2 id="review-head" className="label">
        Review · from papers you read
      </h2>
      {reviews.length > 0 && (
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
                  <form action={answer} className="review-actions">
                    <input type="hidden" name="paper" value={r.paperId} />
                    <input type="hidden" name="question" value={r.question} />
                    <button type="submit" name="result" value="got" disabled={pending}>
                      Got it
                    </button>
                    <button type="submit" name="result" value="missed" disabled={pending}>
                      Missed it
                    </button>
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
      <p className="review-ack meta" role="status">
        {ack ? ackLine(ack) : ""}
      </p>
    </section>
  );
}
