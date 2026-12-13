import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Breakdown } from "@/learn/types";
import { LearnPanel } from "./LearnPanel";
import type { BreakdownState } from "./learn";

const breakdown: Breakdown = {
  problem: "Small models fail at long tasks.",
  keyIdea: "Sample many plans and let a verifier pick the best.",
  steps: [
    { title: "Sample plans", explanation: "The base model writes several plans.", place: { page: 2, quote: "Our method first samples candidate plans from the base model." } },
    { title: "Score plans", explanation: "A verifier scores each plan.", place: null },
  ],
  results: "A 12% gain on long tasks.",
  whyItMatters: "Cheap models can handle agent tasks.",
  keyTerms: [{ term: "Verifier", explanation: "A model that checks an answer. It gives a score.", place: { page: 3, quote: "The verifier ranks plans by their expected success." } }],
  questions: [],
};

const html = (state: BreakdownState) => renderToStaticMarkup(createElement(LearnPanel, { state, onGo: () => {}, onClose: () => {} })).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'");

describe("the Learn panel", () => {
  it("shows the breakdown as cards, in order", () => {
    const text = html({ status: "ready", breakdown });
    const order = ["The problem", "The key idea", "How it works", "Walk me through it", "Results", "Why it matters", "Key terms"].map((t) => text.indexOf(t));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("says each step's page, or that it points at no passage", () => {
    const text = html({ status: "ready", breakdown });
    expect(text).toMatch(/Sample plans.*Page 2/s);
    expect(text).toMatch(/Score plans.*No passage marked/s);
    expect(text).toMatch(/Verifier.*Page 3/s);
  });

  it("says in plain words that the breakdown is being made", () => {
    expect(html({ status: "making" })).toMatch(/Making the breakdown.*fills in here by itself/s);
  });

  it("says why it couldn't be made, and that the reader still works", () => {
    const text = html({ status: "failed", why: "Gemini's quota is used up for now." });
    expect(text).toMatch(/Couldn't make the breakdown/);
    expect(text).toContain("quota is used up for now");
    expect(text).toMatch(/Everything else in the reader works as usual/);
  });
});
