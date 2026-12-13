import { describe, expect, it } from "vitest";
import type { Item, RankedItem } from "@/store/types";
import { closeness, closenessCutoff, industriesOf, matchScore, parseQuery, search, searchItems, type Meaning } from "./search";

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
    expect(search(ranked, ok("passkeys"), 1)).toEqual({ results: [ranked[0]], total: 3, close: 0 });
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
  const judged = (o: number, c = 3) => ({ opportunity: o, opportunityReason: "", commercial: c, commercialReason: "", difficulty: 3, difficultyReason: "", barriers: 3, barriersReason: "", scale: 5 as const });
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

describe("search by meaning", () => {
  const judged = (o: number) => ({ opportunity: o, opportunityReason: "", commercial: 3, commercialReason: "", difficulty: 3, difficultyReason: "", barriers: 3, barriersReason: "", scale: 5 as const });
  const stored = (id: string, title: string, o = 3): Item =>
    ({ paper: { id, title, abstract: "", authors: [], categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z" }, judged: judged(o), citationCount: null, repos: [], judgedAt: "" }) as unknown as Item;
  const none = { liked: [], disliked: [] };
  const ids = (found: { results: RankedItem[] }) => found.results.map((i) => i.paper.id);
  /** A unit vector at `deg` degrees from the query's [1, 0]: closeness is its cosine. */
  const at = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  /** A unit vector whose closeness to the query's [1, 0] is `c`. */
  const near = (c: number) => [c, Math.sqrt(1 - c * c)];
  const meaning = (vectors: Record<string, number[]>, gap = 1, floor = 0.5): Meaning => ({ query: [1, 0], vectors: new Map(Object.entries(vectors)), gap, floor });

  it("measures closeness as the dot product of unit vectors", () => {
    expect(closeness([1, 0], [1, 0])).toBe(1);
    expect(closeness([1, 0], [0, 1])).toBe(0);
    expect(closeness([1, 0], at(60))).toBeCloseTo(0.5);
  });

  it("puts the closest paper first, whatever the reader's ranking or the words say", () => {
    const items = [stored("best", "Clinical record privacy", 5), stored("near", "Hospital data", 1), stored("far", "Privacy tools for hospitals", 3)];
    const found = searchItems(items, ok("privacy tools for hospitals"), {}, none, meaning({ best: at(40), near: at(10), far: at(55) }));
    expect(ids(found)).toEqual(["near", "best", "far"]);
    expect(found.total).toBe(3);
  });

  it("keeps papers within the gap of the best match, even when every paper sits in a narrow band", () => {
    // closeness as real searches give it: everything between 0.6 and 0.83
    const items = ["a", "b", "c", "d", "e"].map((id) => stored(id, `Paper ${id}`));
    const vectors = { a: near(0.827), b: near(0.82), c: near(0.76), d: near(0.75), e: near(0.6) };
    expect(ids(searchItems(items, ok("making coding agents cheaper"), {}, none, meaning(vectors, 0.07, 0.62)))).toEqual(["a", "b", "c"]);
  });

  it("keeps nothing below the floor, so a search with no good match stays short", () => {
    const items = ["a", "b", "c"].map((id) => stored(id, `Paper ${id}`));
    const vectors = { a: near(0.64), b: near(0.61), c: near(0.6) };
    expect(ids(searchItems(items, ok("startup ideas in climate"), {}, none, meaning(vectors, 0.07, 0.62)))).toEqual(["a"]);
    expect(ids(searchItems(items, ok("startup ideas in climate"), {}, none, meaning({ b: near(0.61), c: near(0.6) }, 0.07, 0.62)))).toEqual([]);
  });

  it("leaves out weak matches even when they use the words", () => {
    const items = [stored("close", "De-identifying clinical notes"), stored("weak", "Privacy tools for hospitals")];
    expect(ids(searchItems(items, ok("privacy tools for hospitals"), {}, none, meaning({ close: near(0.7), weak: near(0.62) }, 0.07, 0.6)))).toEqual(["close"]);
  });

  it("sets the line from the best match among the papers searched, so it moves with the filters", () => {
    // with the 0.83 paper filtered out, 0.7 is the best and 0.65 is within the gap
    const items = [stored("x", "Paper x"), stored("y", "Paper y")];
    const vectors = { x: near(0.7), y: near(0.65), outside: near(0.83) };
    expect(ids(searchItems(items, ok("query"), {}, none, meaning(vectors, 0.07, 0.62)))).toEqual(["x", "y"]);
  });

  it("works out the cutoff from the gap and the floor", () => {
    expect(closenessCutoff([0.827, 0.7, 0.6], { gap: 0.07, floor: 0.62 })).toBeCloseTo(0.757);
    expect(closenessCutoff([0.658, 0.6], { gap: 0.07, floor: 0.62 })).toBe(0.62);
    expect(closenessCutoff([], { gap: 0.07, floor: 0.62 })).toBe(0.62);
  });

  it("finds papers without a vector yet by words, after the meaning results", () => {
    const items = [stored("new", "Hospital privacy tools", 5), stored("embedded", "Clinical de-identification", 1), stored("new-off", "Rust compilers", 5)];
    const found = searchItems(items, ok("hospital privacy"), {}, none, meaning({ embedded: at(30) }));
    expect(ids(found)).toEqual(["embedded", "new"]);
    expect(found.total).toBe(2);
    // only the first is close in meaning; the count line mustn't call the word match close
    expect(found.close).toBe(1);
  });

  it("searches only the items it is given, so the industry and time filters still apply", () => {
    const items = [stored("in", "Inside the filter")];
    expect(ids(searchItems(items, ok("anything"), {}, none, meaning({ in: at(10), outside: at(0) })))).toEqual(["in"]);
  });

  it("lets the reader's ranking break ties only", () => {
    const items = [stored("low", "Passkey rollout", 1), stored("high", "Firewall rules", 5), stored("closest", "Account recovery", 1)];
    const vectors = { low: at(30), high: at(30), closest: at(5) };
    expect(ids(searchItems(items, ok("query"), {}, none, meaning(vectors)))).toEqual(["closest", "high", "low"]);
    expect(ids(searchItems(items, ok("query"), { feedback: new Map([["low", 100]]) }, none, meaning(vectors)))).toEqual(["closest", "low", "high"]);
    // and so does the personal ranking, between equal scores
    const even = [stored("a-other", "Firewall rules"), stored("liked-like", "Passkey rollout"), stored("closest", "Account recovery")];
    const evenVectors = { "a-other": at(30), "liked-like": at(30), closest: at(5) };
    const liked = [{ id: "x", title: "Passkey rollout", abstract: "", authors: [], categories: [] }] as unknown as Item["paper"][];
    expect(ids(searchItems(even, ok("query"), {}, none, meaning(evenVectors)))).toEqual(["closest", "a-other", "liked-like"]);
    expect(ids(searchItems(even, ok("query"), {}, { liked, disliked: [] }, meaning(evenVectors)))).toEqual(["closest", "liked-like", "a-other"]);
  });
});
