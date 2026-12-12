import { describe, expect, it } from "vitest";
import type { Item, RankedItem } from "@/store/types";
import { industriesOf, matchScore, parseQuery, search, searchItems } from "./search";

const ok = (q: string) => {
  const parsed = parseQuery(q);
  if (parsed.kind !== "ok") throw new Error(`not a query: ${q}`);
  return parsed;
};
const item = (id: string, title: string, abstract = "", categories = ["cs.CR"]): RankedItem =>
  ({ paper: { id, title, abstract, categories }, judged: {}, citationCount: null, repos: [], rank: 0, combined: 0 }) as unknown as RankedItem;

describe("parseQuery", () => {
  it("tells empty, too short and real queries apart", () => {
    expect(parseQuery("")).toEqual({ kind: "empty" });
    expect(parseQuery("   ")).toEqual({ kind: "empty" });
    expect(parseQuery("ai")).toEqual({ kind: "short", ignored: ["ai"] });
    expect(parseQuery("the of")).toEqual({ kind: "short", ignored: [] });
    expect(ok("Passkeys for the web")).toEqual({ kind: "ok", words: ["passkey", "web"], phrase: "passkeys for the web", ignored: [] });
  });

  it("drops a plural s only from longer words", () => {
    expect(ok("news").words).toEqual(["news"]);
    expect(ok("analysis").words).toEqual(["analysis"]);
    expect(ok("evals agents").words).toEqual(["eval", "agent"]);
    expect(matchScore({ title: "Newton's method", abstract: "a new approach" }, ok("news"))).toBe(0);
  });

  it("finds the singular of short plurals as a whole word", () => {
    expect(matchScore({ title: "Evaluating LLM agents", abstract: "" }, ok("llms"))).toBeGreaterThan(0);
    expect(matchScore({ title: "Cheap LLMs", abstract: "" }, ok("llms"))).toBeGreaterThan(0);
    expect(matchScore({ title: "Rate limits in public API gateways", abstract: "" }, ok("apis"))).toBeGreaterThan(0);
    expect(matchScore({ title: "Shared GPU inference servers", abstract: "" }, ok("gpus"))).toBeGreaterThan(0);
    expect(matchScore({ title: "Apiary data", abstract: "" }, ok("apis"))).toBe(0);
    expect(matchScore({ title: "A new lens", abstract: "" }, ok("lens"))).toBeGreaterThan(0);
    expect(matchScore({ title: "Length limits", abstract: "" }, ok("lens"))).toBe(0);
  });

  it("ignores accents and keeps short words with digits", () => {
    expect(ok("Café naïve über").words).toEqual(["cafe", "naive", "uber"]);
    expect(matchScore({ title: "Caffeine and Bernoulli", abstract: "" }, ok("café über"))).toBe(0);
    expect(matchScore({ title: "Naive Bayes for spam", abstract: "" }, ok("naïve bayes"))).toBeGreaterThan(0);
    expect(ok("ﬁne-tuning").words).toEqual(["fine", "tuning"]);
    expect(ok("5g networks").words).toEqual(["5g", "network"]);
    expect(ok("gpt-4 agents")).toMatchObject({ words: ["gpt", "agent"], ignored: ["4"] });
  });

  it("keeps words that are common in papers but meaningful to search for", () => {
    expect(ok("data model").words).toEqual(["data", "model"]);
    expect(ok("access").words).toEqual(["access"]);
  });
});

describe("matchScore", () => {
  it("needs every word, counts title hits double and finds word starts", () => {
    const q = ok("agent evals");
    expect(matchScore({ title: "Evaluating browser agents", abstract: "" }, q)).toBe(4);
    expect(matchScore({ title: "Browser agents", abstract: "We run an evaluation." }, q)).toBe(3);
    expect(matchScore({ title: "Browser agents", abstract: "No tests here." }, q)).toBe(0);
    expect(matchScore({ title: "Reagents", abstract: "evaluation" }, q)).toBe(0);
  });

  it("adds a point when the query appears as typed", () => {
    expect(matchScore({ title: "Prompt injection in browser agents", abstract: "" }, ok("prompt injection"))).toBe(5);
    expect(matchScore({ title: "Injection of a prompt", abstract: "" }, ok("prompt injection"))).toBe(4);
  });
});

describe("search", () => {
  it("orders by match, then by the reader's ranking, and counts all matches", () => {
    const ranked = [
      item("a", "Passkey recovery", "abstract mentions nothing else"),
      item("b", "Account recovery flows", "Uses passkeys."),
      item("c", "Unrelated"),
      item("d", "Passkeys in the browser"),
    ];
    const { results, total } = search(ranked, ok("passkeys"));
    expect(results.map((r) => r.paper.id)).toEqual(["a", "d", "b"]);
    expect(total).toBe(3);
    expect(search(ranked, ok("passkeys"), 1)).toEqual({ results: [ranked[0]], total: 3 });
  });
});

describe("industriesOf", () => {
  it("maps categories to industries", () => {
    expect(industriesOf(["cs.CR"])).toEqual(["security"]);
    expect(industriesOf(["cs.SE", "cs.MA"])).toEqual(["ai-tools", "dev-tools"]);
    expect(industriesOf(["math.CO"])).toEqual([]);
  });
});

describe("searchItems", () => {
  const judged = (o: number, c = 3) => ({ opportunity: o, opportunityReason: "", commercial: c, commercialReason: "", difficulty: 3, difficultyReason: "", barriers: 3, barriersReason: "" });
  const stored = (id: string, title: string, o: number, c?: number): Item =>
    ({ paper: { id, title, abstract: "", authors: [], categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z" }, judged: judged(o, c), citationCount: null, repos: [], judgedAt: "" }) as unknown as Item;
  const none = { liked: [], disliked: [] };
  const items = [stored("low", "Passkey rollout", 4), stored("high", "Passkey recovery", 5), stored("near", "Passkey recovery codes", 3), stored("off", "Firewalls", 5)];
  const ids = (found: { results: RankedItem[] }) => found.results.map((i) => i.paper.id);

  it("puts the best match first, then the reader's order among equal matches", () => {
    expect(ids(searchItems(items, ok("passkey rollout"), {}, none))).toEqual(["low"]);
    const all = searchItems(items, ok("passkey"), {}, none);
    expect(all.total).toBe(3);
    expect(ids(all)).toEqual(["high", "low", "near"]);
    // thumbs are part of the reader's order
    expect(ids(searchItems(items, ok("passkey"), { feedback: new Map([["low", 100]]) }, none))).toEqual(["low", "high", "near"]);
  });

  it("ranks equal matches by the reader's mix", () => {
    const two = [stored("idea", "Passkey idea", 5, 1), stored("cash", "Passkey cash", 1, 5)];
    expect(ids(searchItems(two, ok("passkey"), {}, none))).toEqual(["idea", "cash"]);
    // top right of the pad: commercial potential
    expect(ids(searchItems(two, ok("passkey"), { mix: { x: 100, y: 0 } }, none))).toEqual(["cash", "idea"]);
  });

  it("lets the reader's taste break ties between equal matches", () => {
    const liked = [{ id: "x", title: "Passkey rollout", abstract: "", authors: [], categories: [] }] as unknown as Item["paper"][];
    expect(ids(searchItems(items, ok("passkey"), {}, { liked, disliked: [] }))[0]).toBe("low");
  });
});
