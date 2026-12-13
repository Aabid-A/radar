import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DueReview } from "@/learn/review";
import type { ReviewAck } from "./ack";
import { ReviewQuestions } from "./ReviewQuestions";

// The last answer, as useActionState would hold it after the review action returned.
const state = vi.hoisted(() => ({ ack: null as ReviewAck | null, pending: false }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useActionState: (action: unknown) => [state.ack, action, state.pending] };
});
vi.mock("./actions", () => ({ review: async () => ({ kind: "failed" }) }));

const due = (paperId: string, question: number): DueReview => ({ paperId, title: `Paper ${paperId}`, question, text: `Question ${question}?`, answer: `Answer ${question}.` });
const html = (reviews: DueReview[]) => renderToStaticMarkup(createElement(ReviewQuestions, { reviews }));
const ackText = (markup: string) => /<p class="review-ack meta" role="status">([^<]*)<\/p>/.exec(markup)?.[1];

afterEach(() => {
  state.ack = null;
  state.pending = false;
});

describe("ReviewQuestions", () => {
  it("draws nothing, not even a heading, when nothing is due and nothing was answered", () => {
    expect(html([])).toBe("");
  });

  it("shows each question, with its answer, its paper and Got it / Missed it behind a tap", () => {
    const markup = html([due("2612.00001", 0), due("cs/0501001", 2)]);
    expect(markup).toContain("Review · from papers you read");
    expect(markup.match(/<details class="review-item">/g)).toHaveLength(2);
    expect(markup).toContain('<span class="review-question">Question 2?</span>');
    expect(markup).toContain("<p>Answer 2.</p>");
    expect(markup).toContain('href="/paper/cs/0501001">Paper cs/0501001</a>');
    expect(markup).toContain('name="paper" value="cs/0501001"');
    expect(markup).toContain('name="question" value="2"');
    expect(markup).toMatch(/<button type="submit"[^>]*value="got"[^>]*>Got it<\/button>/);
    expect(markup).toMatch(/<button type="submit"[^>]*value="missed"[^>]*>Missed it<\/button>/);
    expect(ackText(markup)).toBe("");
  });

  it("says where the last answer left its question", () => {
    state.ack = { kind: "got", days: 3 };
    expect(ackText(html([due("p", 1)]))).toBe("Got it, see you in 3 days.");
  });

  it("keeps the section with its line after the last question is answered", () => {
    state.ack = { kind: "missed" };
    const markup = html([]);
    expect(markup).toContain("Review · from papers you read");
    expect(markup).not.toContain("review-list");
    expect(ackText(markup)).toBe("Back tomorrow.");
  });

  it("says in plain words when an answer wasn't kept", () => {
    state.ack = { kind: "not-due" };
    expect(ackText(html([due("p", 0)]))).toBe("That question was already answered today, so nothing changed.");
  });

  it("can't be pressed twice while an answer is on its way", () => {
    state.pending = true;
    expect(html([due("p", 0)]).match(/disabled=""/g)).toHaveLength(2);
  });
});
