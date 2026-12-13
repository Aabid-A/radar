/**
 * What Today says after a review answer (ui-design rule 6): where a kept answer leaves the question, or, when the
 * answer wasn't kept, why in plain words.
 */
export type ReviewAck =
  | { kind: "got"; days: number }
  | { kind: "missed" }
  /** The question wasn't due any more: answered on another device, or the day turned over. */
  | { kind: "not-due" }
  /** Radar couldn't keep it: a bad form, the hosted site, or the database failed. */
  | { kind: "failed" };

/** The quiet line shown under the review questions. */
export function ackLine(ack: ReviewAck): string {
  switch (ack.kind) {
    case "got":
      return ack.days === 1 ? "Got it, see you tomorrow." : `Got it, see you in ${ack.days} days.`;
    case "missed":
      return "Back tomorrow.";
    case "not-due":
      return "That question was already answered today, so nothing changed.";
    case "failed":
      return "Couldn't save that answer. Try again.";
  }
}
