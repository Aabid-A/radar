import { describe, expect, it } from "vitest";
import type { RankedItem } from "@/store/types";
import { industriesOf, matchScore, parseQuery, search } from "./search";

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
    expect(parseQuery("ai")).toEqual({ kind: "short" });
    expect(parseQuery("the of")).toEqual({ kind: "short" });
    expect(ok("Passkeys for the web")).toEqual({ kind: "ok", words: ["passkey", "web"], phrase: "passkeys for the web" });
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
