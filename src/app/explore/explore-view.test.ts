import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { mixToWeights } from "@/rank/mix";
import { parseQuery } from "@/rank/search";
import type { Item } from "@/store/types";
import { rowFacts } from "@/app/today-view";
import {
  exploreCount,
  exploreEmpty,
  exploreHref,
  exploreList,
  keptFields,
  MAX_ROWS,
  moreHref,
  PAGE_SIZE,
  parseExploreQ,
  parseExploreSince,
  parseLimit,
  searchCount,
  searchEmpty,
  searchHint,
  wordsBecauseLine,
  searchRows,
  timeFilters,
  undoSince,
  weightsOf,
} from "./explore-view";

const item = (id: string, cats: string[], o: number, c = 3): Item => ({
  paper: { id, title: id, authors: [], abstract: "x", categories: cats, publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null },
  judged: { opportunity: o, opportunityReason: "o", commercial: c, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" , scale: 5 as const},
  citationCount: null,
  repos: [],
  judgedAt: "2026-12-01T06:00:00Z",
});

describe("time filters", () => {
  it("opens on this month, and reads only week and any from the link", () => {
    expect(parseExploreSince(undefined)).toBe("month");
    expect(parseExploreSince("week")).toBe("week");
    expect(parseExploreSince("any")).toBe("any");
    expect(parseExploreSince("year")).toBe("month");
    expect(parseExploreSince(["week"])).toBe("month");
  });

  it("presses the active filter; this month sends nothing", () => {
    expect(timeFilters("month")).toEqual([
      { label: "This week", pressed: false, value: "week" },
      { label: "This month", pressed: true, value: undefined },
      { label: "All time", pressed: false, value: "any" },
    ]);
  });
});

describe("parseLimit", () => {
  it("shows whole pages, from one page up to the cap", () => {
    expect(parseLimit(undefined)).toBe(PAGE_SIZE);
    expect(parseLimit("40")).toBe(40);
    expect(parseLimit("41")).toBe(60);
    expect(parseLimit("0")).toBe(PAGE_SIZE);
    expect(parseLimit("-5")).toBe(PAGE_SIZE);
    expect(parseLimit("9999")).toBe(MAX_ROWS);
    expect(parseLimit("lots")).toBe(PAGE_SIZE);
  });
});

describe("exploreList", () => {
  const items = [item("sec", ["cs.CR"], 5), item("fin", ["q-fin.TR"], 4), item("dev", ["cs.SE"], 3), item("sec2", ["cs.CR"], 2)];
  const ids = (r: ReturnType<typeof exploreList>) => r.rows.map((x) => `${x.item.paper.id}${x.undo ? "(undo)" : ""}`);

  it("ranks every item best first, numbered from 1", () => {
    const r = exploreList(items, {}, new Set(), 20);
    expect(ids(r)).toEqual(["sec", "fin", "dev", "sec2"]);
    expect(r.rows.map((x) => x.item.rank)).toEqual([1, 2, 3, 4]);
    expect(r.total).toBe(4);
  });

  it("stops at the limit and still counts the rest", () => {
    const r = exploreList(items, {}, new Set(), 2);
    expect(ids(r)).toEqual(["sec", "fin"]);
    expect(r.total).toBe(4);
  });

  it("leaves hidden items out, but keeps one hidden just now in its slot with Undo", () => {
    expect(ids(exploreList(items, { hidden: new Set(["fin"]) }, new Set(), 20))).toEqual(["sec", "dev", "sec2"]);
    const r = exploreList(items, { hidden: new Set(["fin", "dev"]) }, new Set(["fin"]), 20);
    expect(ids(r)).toEqual(["sec", "fin(undo)", "sec2"]);
    expect(r.total).toBe(2);
  });

  it("narrows to one industry", () => {
    expect(ids(exploreList(items, { industry: "security" }, new Set(), 20))).toEqual(["sec", "sec2"]);
  });

  it("follows the mix, and the scores follow the order", () => {
    const pair = [item("opp", ["cs.CR"], 5, 1), item("money", ["cs.CR"], 1, 5)];
    const mix = { x: 100, y: 0 }; // the commercial corner
    const r = exploreList(pair, { mix }, new Set(), 20);
    expect(ids(r)).toEqual(["money", "opp"]);
    const weights = weightsOf(mix);
    expect(weights).toEqual(mixToWeights(mix, RANK_CONFIG.weights));
    const scores = r.rows.map((x) => rowFacts(x.item, weights).score);
    expect(scores[0]).toBeGreaterThanOrEqual(scores[1]!);
  });
});

describe("links", () => {
  const state = { since: "month" as const, limit: PAGE_SIZE };

  it("writes only what differs from the defaults", () => {
    expect(exploreHref(state)).toBe("/explore");
    expect(exploreHref({ industry: "fintech", since: "any", mix: { x: 92, y: 10 }, limit: 40 })).toBe("/explore?industry=fintech&since=any&mix=92,10&limit=40");
  });

  it("shows 20 more while there are more, up to the cap", () => {
    expect(moreHref(state, 20)).toBeUndefined();
    expect(moreHref(state, 21)).toBe("/explore?limit=40");
    expect(moreHref({ ...state, industry: "security", limit: 40 }, 100)).toBe("/explore?industry=security&limit=60");
    expect(moreHref({ ...state, limit: MAX_ROWS }, 500)).toBeUndefined();
  });

  it("keeps the other filter and the mix in a filter form, and starts again from one page", () => {
    const s = { industry: "security" as const, since: "week" as const, mix: { x: 50, y: 50 }, limit: 60 };
    expect(keptFields(s, "industry")).toEqual([
      ["since", "week"],
      ["mix", "50,50"],
    ]);
    expect(keptFields(s, "since")).toEqual([
      ["industry", "security"],
      ["mix", "50,50"],
    ]);
  });

  it("keeps a search through the filters, and the filters through a new search", () => {
    const s = { q: "agent evals", industry: "ai-tools" as const, since: "any" as const, mix: { x: 50, y: 50 }, limit: 40 };
    expect(exploreHref(s)).toBe("/explore?q=agent+evals&industry=ai-tools&since=any&mix=50,50&limit=40");
    expect(keptFields(s, "since")).toEqual([
      ["q", "agent evals"],
      ["industry", "ai-tools"],
      ["mix", "50,50"],
    ]);
    expect(keptFields(s, "q")).toEqual([
      ["industry", "ai-tools"],
      ["since", "any"],
      ["mix", "50,50"],
    ]);
    expect(moreHref(s, 100)).toBe("/explore?q=agent+evals&industry=ai-tools&since=any&mix=50,50&limit=60");
  });
});

describe("search", () => {
  const ok = (q: string) => {
    const parsed = parseQuery(q);
    if (parsed.kind !== "ok") throw new Error(q);
    return parsed;
  };
  const short = parseQuery("ai");
  if (short.kind !== "short") throw new Error("ai");

  it("reads the search from the link, trimmed", () => {
    expect(parseExploreQ(undefined)).toBeUndefined();
    expect(parseExploreQ("  ")).toBeUndefined();
    expect(parseExploreQ(" passkeys ")).toBe("passkeys");
    expect(parseExploreQ(["passkeys"])).toBeUndefined();
  });

  it("numbers the matches and keeps hidden ones with Undo", () => {
    const a = { ...item("a", ["cs.CR"], 5), rank: 7, combined: 0 };
    const b = { ...item("b", ["cs.CR"], 4), rank: 2, combined: 0 };
    const rows = searchRows([a, b], new Set(["b"]), 20);
    expect(rows.map((r) => [r.item.paper.id, r.item.rank, r.undo])).toEqual([
      ["a", 1, false],
      ["b", 2, true],
    ]);
    expect(searchRows([a, b], new Set(), 1)).toHaveLength(1);
  });

  it("says what was searched, where and when", () => {
    expect(searchCount(3, "passkeys", ok("passkeys"), "any", undefined)).toBe("3 papers matching “passkeys” from any time, best match first.");
    expect(searchCount(1, "ai agents", ok("ai agents"), "week", "fintech")).toBe(
      "1 paper matching “ai agents” in Fintech this week, best match first. Left out: ai (too short).",
    );
  });

  it("says a search by meaning found papers close to what was typed, every word counted", () => {
    expect(searchCount(12, "privacy tools for hospitals", ok("privacy tools for hospitals"), "any", undefined, "meaning")).toBe(
      "12 papers close to “privacy tools for hospitals” from any time, closest first.",
    );
    expect(searchCount(1, "ai agents", ok("ai agents"), "week", "fintech", "meaning")).toBe("1 paper close to “ai agents” in Fintech this week, closest first.");
    expect(searchEmpty(ok("passkeys"), "month", undefined, "meaning")).toBe("No papers this month come close to that search");
    expect(searchEmpty(ok("passkeys"), "any", "security", "meaning")).toBe("No judged papers in Security come close to that search");
    expect(searchHint("meaning")).toBe("Try describing it in other words.");
    expect(searchHint("words")).toBe("Try fewer or shorter words.");
  });

  it("says in one plain line, in reader words, why a search went by words", () => {
    expect(wordsBecauseLine("limit")).toBe("Matched by words only: Gemini asked Radar to slow down. Try again in a minute.");
    expect(wordsBecauseLine("slow")).toBe("Matched by words only: search by meaning took too long. Try again.");
    expect(wordsBecauseLine("failed")).toBe("Matched by words only: search by meaning isn't answering just now. Try again shortly.");
    expect(wordsBecauseLine("no-key")).toBe("Search by meaning isn't set up on this Radar, so these match your words.");
    expect(wordsBecauseLine("no-vectors")).toBe("Matched by words only: these papers can't be searched by meaning until the next update.");
    for (const because of ["limit", "slow", "failed", "no-key", "no-vectors"] as const) {
      expect(wordsBecauseLine(because)).not.toMatch(/GEMINI_API_KEY|vector|quota|env/i);
    }
  });

  it("says no papers, not 0 papers closest first, when a search finds nothing", () => {
    expect(searchCount(0, "zxqv", ok("zxqv"), "any", undefined, "meaning", 0)).toBe("No papers close to “zxqv” from any time.");
    expect(searchCount(0, "zxqv", ok("zxqv"), "week", "fintech")).toBe("No papers matching “zxqv” in Fintech this week.");
  });

  it("doesn't call word matches close in a search by meaning", () => {
    expect(searchCount(15, "hospital privacy", ok("hospital privacy"), "any", undefined, "meaning", 12)).toBe(
      "12 papers close to “hospital privacy” from any time, closest first, then 3 matching its words.",
    );
    expect(searchCount(1, "hospital privacy", ok("hospital privacy"), "week", undefined, "meaning", 0)).toBe(
      "1 paper matching “hospital privacy” this week, best match first.",
    );
  });

  it("says when nothing matches or the words are too short", () => {
    expect(searchEmpty(ok("passkeys"), "month", undefined)).toBe("No papers this month mention all of those words");
    expect(searchEmpty(ok("passkeys"), "any", "security")).toBe("No judged papers in Security mention all of those words");
    expect(searchEmpty(short, "any", undefined)).toBe("Type a word of at least 3 letters to search. Left out: ai (too short).");
  });
});

describe("words", () => {
  it("counts the list, naming the filters", () => {
    expect(exploreCount(42, "month", undefined, false)).toBe("42 papers this month, best first");
    expect(exploreCount(1, "week", "fintech", true)).toBe("1 paper in Fintech this week, ranked for you");
    expect(exploreCount(300, "any", undefined, false)).toBe("300 papers from any time, best first");
  });

  it("says what is missing", () => {
    expect(exploreEmpty("week", "security")).toBe("No papers in Security this week");
    expect(exploreEmpty("any", undefined)).toBe("No judged papers yet");
  });

  it("keeps Undo for 10 minutes", () => {
    expect(undoSince(new Date("2026-12-12T12:00:00Z"))).toBe("2026-12-12T11:50:00.000Z");
  });
});
