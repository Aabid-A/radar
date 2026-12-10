import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Paper } from "@/sources/arxiv/types";
import type { Judged } from "@/store/types";
import { frontPage } from "./front";

const paper = (id: string, category: string, publishedAt: string): Paper => ({
  id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: [category], publishedAt, updatedAt: publishedAt, absUrl: `u/${id}`, pdfUrl: null,
});
const judged = (opportunity: number): Judged => ({
  opportunity, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b",
});

describe("frontPage", () => {
  it("takes each industry's most relevant paper of any date, and marks industries with none", async () => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers([paper("old-best", "cs.CR", "2026-01-05T00:00:00Z"), paper("new-ok", "cs.CR", "2026-12-07T00:00:00Z"), paper("other", "cs.RO", "2026-12-07T00:00:00Z")]);
    await store.saveScores("old-best", judged(5));
    await store.saveScores("new-ok", judged(3));
    await store.saveScores("other", judged(5));
    const entries = await frontPage(store);
    expect(entries.find((e) => e.industry === "security")?.top?.paper.id).toBe("old-best");
    expect(entries.filter((e) => !e.top).length).toBe(entries.length - 1);
  });
});
