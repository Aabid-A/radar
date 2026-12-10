import { describe, expect, it } from "vitest";
import type { Store } from "@/store";
import type { RankedItem } from "@/store/types";
import { frontPage } from "./front";

const item = { rank: 1, paper: { title: "Top" } } as unknown as RankedItem;

describe("frontPage", () => {
  it("takes the top item of the latest week, and marks industries with no briefing", async () => {
    const store = {
      listBriefingWeeks: async (i: string) => (i === "security" ? ["2026-W10", "2026-W09"] : []),
      getBriefing: async (i: string, w: string) => ({ industry: i, week: w, items: [item], publishedAt: "" }),
    } as unknown as Store;
    const entries = await frontPage(store);
    const security = entries.find((e) => e.industry === "security");
    expect(security?.week).toBe("2026-W10");
    expect(security?.top).toBe(item);
    expect(entries.filter((e) => !e.top).length).toBe(entries.length - 1);
  });
});
