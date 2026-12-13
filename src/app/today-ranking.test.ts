import { describe, expect, it } from "vitest";
import type { Industry } from "@/config/industries";
import { PERSONAL_OWNER } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { UNDO_MINUTES } from "@/app/explore/explore-view";
import { notForMe, saveItem, undoNotForMe } from "@/rank/feedback";
import type { Mix } from "@/rank/mix";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { loadToday } from "./today-ranking";
import { countLine, emptyLine } from "./today-view";

/** A time in December 2026 on the laptop's own clock. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

/** A personal Radar whose clock the test sets: `judge` is an update's judging, `view` one opening of Today. */
async function radar() {
  let clock = at(1, 0);
  const store = createStore(openSqlite(":memory:"), () => clock, { personal: true });
  await store.migrate();
  return {
    store,
    /** Judges new papers at `time`: [id, opportunity, category, words]. */
    async judge(time: Date, papers: [id: string, opportunity: number, category?: string, words?: string][]) {
      clock = time;
      await store.savePapers(
        papers.map(([id, , category = "cs.CR", words = id]) => ({
          id, title: words, authors: [], abstract: words, categories: [category],
          publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null,
        })),
      );
      for (const [id, opportunity] of papers)
        await store.saveScores(id, {
          opportunity, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b", scale: 5 as const,
        });
    },
    async press(time: Date, action: typeof notForMe, id: string) {
      clock = time;
      await action(store, PERSONAL_OWNER, id);
    },
    async view(time: Date, options: { industry?: Industry; mix?: Mix } = {}) {
      clock = time;
      const list = await loadToday(store, PERSONAL_OWNER, await loadReactions(store, PERSONAL_OWNER), options, time);
      return {
        ids: list.rows.map((r) => `${r.item.paper.id}${r.undo ? "(undo)" : ""}`),
        line: list.rows.length > 0 ? countLine(list, list.day!, options.industry) : emptyLine(list, options.industry),
      };
    },
  };
}

const many = (prefix: string, n: number): [string, number][] => Array.from({ length: n }, (_, i) => [`${prefix}${String(i).padStart(2, "0")}`, 1 + (i % 5)]);

describe("loadToday", () => {
  it("shows the same papers on every view of the day, filtering in between included", async () => {
    const r = await radar();
    await r.judge(at(12, 6, 31), many("p", 14));
    const first = await r.view(at(12, 7));
    expect(first.ids).toHaveLength(10);
    expect(first.line).toBe("Top 10 of 14 papers judged today");
    await r.view(at(12, 7, 1), { industry: "fintech" });
    for (const later of [at(12, 7, 5), at(12, 13), at(12, 23, 59)]) expect(await r.view(later)).toEqual(first);
  });

  it("keeps the last list when later days judge nothing, and says which day it is from", async () => {
    const r = await radar();
    await r.judge(at(9, 6, 31), many("p", 14));
    const { ids } = await r.view(at(9, 7));
    // an update that judges nothing writes no judged time, so it looks the same as no update
    await r.judge(at(10, 6, 31), []);
    expect(await r.view(at(10, 0, 5))).toEqual({ ids, line: "Top 10 of 14 papers judged yesterday" });
    expect(await r.view(at(12, 9))).toEqual({ ids, line: "Top 10 of 14 papers judged 9 December" });
  });

  it("counts two updates on one day together", async () => {
    const r = await radar();
    await r.judge(at(12, 6, 31), [["morning", 4]]);
    await r.judge(at(12, 18), [["evening", 5]]);
    expect(await r.view(at(12, 19))).toEqual({ ids: ["evening", "morning"], line: "2 papers judged today, best first" });
  });

  it("puts a new day's papers first, from local midnight on", async () => {
    const r = await radar();
    await r.judge(at(11, 23, 59), [["late", 5]]);
    expect((await r.view(at(11, 23, 59))).ids).toEqual(["late"]);
    await r.judge(at(12, 0), [["midnight", 2]]);
    await r.judge(at(12, 6, 31), [["morning", 3]]);
    expect(await r.view(at(12, 7))).toEqual({ ids: ["morning", "midnight", "late"], line: "2 papers judged today, then 1 from earlier days" });
  });

  it("fills a short morning to 10 with the best from the days before, whatever day", async () => {
    const r = await radar();
    await r.judge(at(4, 6, 31), many("old", 5)); // 8 days before: too old to fill in
    await r.judge(at(9, 6, 31), many("w", 6));
    await r.judge(at(11, 6, 31), many("y", 3));
    await r.judge(at(12, 6, 31), [["a", 2], ["b", 5]]);
    const { ids, line } = await r.view(at(12, 7));
    expect(ids).toEqual(["b", "a", "w04", "w03", "w02", "y02", "w01", "y01", "w00", "w05"]);
    expect(line).toBe("2 papers judged today, then 8 from earlier days");
  });

  it("keeps a re-judged paper on the day it was first judged", async () => {
    const r = await radar();
    await r.judge(at(11, 6, 31), [["y", 3]]);
    await r.judge(at(12, 6, 31), [["t", 2]]);
    await r.store.saveRejudged("y", {
      opportunity: 10, opportunityReason: "o", commercial: 6, commercialReason: "c", difficulty: 5, difficultyReason: "d", barriers: 5, barriersReason: "b", scale: 10,
    });
    expect(await r.view(at(12, 7))).toEqual({ ids: ["t", "y"], line: "1 paper judged today, then 1 from earlier days" });
  });

  it("fills an industry with nothing on the latest day from the day before", async () => {
    const r = await radar();
    await r.judge(at(11, 6, 31), [["money", 5, "q-fin.TR"]]);
    await r.judge(at(12, 6, 31), [["locks", 3]]);
    expect(await r.view(at(12, 7), { industry: "fintech" })).toEqual({ ids: ["money"], line: "Nothing in Fintech judged today: 1 paper from earlier days" });
    expect((await r.view(at(12, 7), { industry: "security" })).ids).toEqual(["locks"]);
  });

  it("has nothing to show before any paper is judged", async () => {
    expect(await (await radar()).view(at(12, 7))).toEqual({ ids: [], line: "Nothing judged yet" });
  });

  it("keeps a Not for me paper's slot with Undo for as long as Explore does, then lets the next paper in", async () => {
    const r = await radar();
    await r.judge(at(12, 6, 31), Array.from({ length: 11 }, (_, i): [string, number] => [`p${String(i).padStart(2, "0")}`, i < 10 ? 4 : 2]));
    const before = await r.view(at(12, 7));
    await r.press(at(12, 7), notForMe, "p03");
    const during = await r.view(at(12, 7, UNDO_MINUTES - 1));
    expect(during.ids).toEqual(before.ids.map((id) => (id === "p03" ? "p03(undo)" : id)));
    expect(during.line).toBe("Top 9 of 10 papers judged today");
    const after = await r.view(at(12, 7, UNDO_MINUTES + 1));
    expect(after.ids).toEqual([...before.ids.filter((id) => id !== "p03"), "p10"]);
    expect(after.line).toBe("10 papers judged today, best first");
  });

  it("is as it was after Undo", async () => {
    const r = await radar();
    await r.judge(at(12, 6, 31), many("p", 12));
    const before = await r.view(at(12, 7));
    await r.press(at(12, 7, 1), notForMe, "p04");
    await r.press(at(12, 7, 2), undoNotForMe, "p04");
    expect(await r.view(at(12, 7, 3))).toEqual(before);
  });

  it("moves similar papers only once Undo has run out", async () => {
    const r = await radar();
    await r.judge(at(12, 6, 31), [
      ["P", 5, "cs.CR", "prompt injection probes for browser agents on real web pages"],
      ["S", 4, "cs.CR", "prompt injection probes for browser agents on crawled web pages"],
      ["U", 3, "cs.CR", "wash trading detection on small crypto exchanges"],
    ]);
    await r.press(at(12, 7), notForMe, "P");
    expect((await r.view(at(12, 7, 5))).ids).toEqual(["P(undo)", "S", "U"]);
    expect((await r.view(at(12, 7, 11))).ids).toEqual(["U", "S"]);
  });

  it("follows likes and the mix", async () => {
    const r = await radar();
    await r.judge(at(11, 6, 31), [["liked", 3, "cs.CR", "wash trading detection on small crypto exchanges"]]);
    await r.judge(at(12, 6, 31), [
      ["S", 4, "cs.CR", "prompt injection probes for browser agents"],
      ["U", 3, "cs.CR", "wash trading detection on large crypto exchanges"],
    ]);
    expect((await r.view(at(12, 7))).ids).toEqual(["S", "U", "liked"]);
    await r.press(at(12, 7), saveItem, "liked");
    expect((await r.view(at(12, 7, 1))).ids).toEqual(["U", "S", "liked"]);
  });
});
