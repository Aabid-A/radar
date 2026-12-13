import type { Owner, ReviewCard, Store } from "@/store/types";

/**
 * Review questions: the questions of the breakdowns of papers the reader opened come back on Today, spaced out
 * by whether the reader got them. A question first comes back the day after its paper was opened. Got it moves
 * it to the next gap; Missed it brings it back tomorrow and starts the gaps again.
 */

/** Days until a question comes back: after opening the paper or missing it, then after each Got it in a row. The last gap repeats. */
export const REVIEW_GAPS = [1, 3, 7, 21] as const;

/** At most this many review questions a day, answered ones included. */
export const REVIEWS_A_DAY = 3;

export const REVIEW_RESULTS = ["got", "missed"] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** A review question due today, with the paper it comes from. `question` is its place in the breakdown's list. */
export type DueReview = { paperId: string; title: string; question: number; text: string; answer: string };

/** A review question due today, before its paper's title is looked up. */
export type DueQuestion = Omit<DueReview, "title">;

/** A paper the reader opened that has a breakdown: when it was first opened, and its questions. */
export type OpenedPaper = { paperId: string; openedAt: string; questions: readonly { question: string; answer: string }[] };

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day of `at` on the Mac's clock, as YYYY-MM-DD, the way Today counts days. */
export const dayOf = (at: Date): string => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** The day `n` days after `day` (both YYYY-MM-DD). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The day a question is due: its card's, or, never answered, the first gap after its paper was opened. */
const dueDay = (card: ReviewCard | undefined, openedAt: string): string => card?.due ?? addDays(dayOf(new Date(openedAt)), REVIEW_GAPS[0]);

const cardKey = (paperId: string, question: number) => `${question}:${paperId}`;

/**
 * Today's review questions: questions due on or before today from `papers`, leaving out papers marked Not for me
 * (`hidden`), at most REVIEWS_A_DAY a day counting those already answered today. The longest-waiting come first,
 * one per paper (a paper answered today has had its one) before a second from any paper; then papers opened
 * earlier, then the breakdown's order. So answering one leaves the others shown where they were.
 */
export function dueReviews(papers: readonly OpenedPaper[], cards: readonly ReviewCard[], hidden: ReadonlySet<string>, now: Date): DueQuestion[] {
  const today = dayOf(now);
  const answeredToday = cards.filter((c) => dayOf(new Date(c.reviewedAt)) === today);
  const room = REVIEWS_A_DAY - answeredToday.length;
  if (room <= 0) return [];
  const byKey = new Map(cards.map((c) => [cardKey(c.paperId, c.question), c]));
  const due = papers
    .filter((p) => !hidden.has(p.paperId))
    .flatMap((p) =>
      p.questions.map((q, i) => ({
        review: { paperId: p.paperId, question: i, text: q.question, answer: q.answer },
        due: dueDay(byKey.get(cardKey(p.paperId, i)), p.openedAt),
        openedAt: p.openedAt,
      })),
    )
    .filter((c) => c.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due) || a.openedAt.localeCompare(b.openedAt) || a.review.question - b.review.question);
  // a paper answered today counts as asked, so answering one question never swaps another shown one for it
  const seen = new Set(answeredToday.map((c) => c.paperId));
  const first = due.filter((c) => !seen.has(c.review.paperId) && seen.add(c.review.paperId));
  const rest = due.filter((c) => !first.includes(c));
  return [...first, ...rest].slice(0, room).map((c) => c.review);
}

/**
 * The card after answering a question today: Got it moves it one gap further out, Missed it brings it back tomorrow
 * and starts the gaps again.
 */
export function answerCard(card: ReviewCard | undefined, paperId: string, question: number, result: ReviewResult, now: Date): ReviewCard {
  const step = result === "got" ? (card?.step ?? 0) + 1 : 0;
  const gap = REVIEW_GAPS[Math.min(step, REVIEW_GAPS.length - 1)] ?? REVIEW_GAPS[0];
  return { paperId, question, step, due: addDays(dayOf(now), gap), reviewedAt: now.toISOString() };
}

/** The opened papers with a breakdown, for dueReviews. Papers without one are skipped before any is read. */
async function openedPapers(store: Store, owner: Owner): Promise<OpenedPaper[]> {
  const [openings, withBreakdown] = await Promise.all([store.listOpenings(owner), store.listBreakdownIds()]);
  const papers = await Promise.all(
    [...openings]
      .filter(([paperId]) => withBreakdown.has(paperId))
      .map(async ([paperId, openedAt]) => {
        const stored = await store.getBreakdown(paperId);
        return stored && stored.breakdown.questions.length > 0 ? { paperId, openedAt, questions: stored.breakdown.questions } : undefined;
      }),
  );
  return papers.filter((p) => p !== undefined);
}

/** Today's questions for this owner, without titles, and the owner's cards they were worked out from. */
async function dueNow(store: Store, owner: Owner, now: Date): Promise<{ due: DueQuestion[]; cards: ReviewCard[] }> {
  const [papers, cards, hidden] = await Promise.all([openedPapers(store, owner), store.listReviewCards(owner), store.listHidden(owner)]);
  return { due: dueReviews(papers, cards, new Set(hidden), now), cards };
}

/** Today's review questions for this owner (see dueReviews), with the titles of their papers. */
export async function loadDueReviews(store: Store, owner: Owner, now: Date): Promise<DueReview[]> {
  const { due } = await dueNow(store, owner, now);
  const titles = new Map<string, string>();
  for (const paperId of new Set(due.map((r) => r.paperId))) {
    const [item] = await store.listItems({ paperId });
    if (item) titles.set(paperId, item.paper.title);
  }
  return due.flatMap((r) => {
    const title = titles.get(r.paperId);
    return title === undefined ? [] : [{ ...r, title }];
  });
}

/**
 * Keep the reader's answer to a review question. Only a question shown on Today today counts: one that isn't
 * due, or a second press from another device, changes nothing. Returns the kept card, or undefined when refused.
 */
export async function answerReview(store: Store, owner: Owner, paperId: string, question: number, result: ReviewResult, now: Date): Promise<ReviewCard | undefined> {
  const { due, cards } = await dueNow(store, owner, now);
  if (!due.some((r) => r.paperId === paperId && r.question === question)) return undefined;
  const card = answerCard(
    cards.find((c) => c.paperId === paperId && c.question === question),
    paperId,
    question,
    result,
    now,
  );
  await store.saveReviewCard(owner, card);
  return card;
}

/** Days from `now` until a kept card comes back. */
export const daysUntil = (card: ReviewCard, now: Date): number =>
  Math.round((Date.parse(`${card.due}T00:00:00Z`) - Date.parse(`${dayOf(now)}T00:00:00Z`)) / 86_400_000);
