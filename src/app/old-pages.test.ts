import { describe, expect, it } from "vitest";
import { oldPageTarget, sinceForTopList, sinceForWeek } from "./old-pages";

// a Saturday; its week started Monday 7 Dec 2026
const now = new Date("2026-12-12T10:00:00Z");
const to = (url: string) => {
  const u = new URL(url, "http://localhost");
  return oldPageTarget(u.pathname, u.searchParams, now);
};

describe("industry pages", () => {
  it("open Explore on that industry, at the industry page's own time filter", () => {
    expect(to("/briefing/fintech")).toBe("/explore?industry=fintech&since=any");
    expect(to("/briefing/fintech?since=any")).toBe("/explore?industry=fintech&since=any");
    expect(to("/briefing/fintech?since=month")).toBe("/explore?industry=fintech");
    expect(to("/briefing/fintech?since=week")).toBe("/explore?industry=fintech&since=week");
    expect(to("/briefing/fintech?since=new")).toBe("/explore?industry=fintech&since=week");
  });

  it("keep a valid mix and drop a broken one", () => {
    expect(to("/briefing/security?since=week&mix=92,10")).toBe("/explore?industry=security&since=week&mix=92,10");
    expect(to("/briefing/security?mix=92%2C10")).toBe("/explore?industry=security&since=any&mix=92,10");
    expect(to("/briefing/security?mix=lots")).toBe("/explore?industry=security&since=any");
  });

  it("send a weekly briefing to the shortest time filter that holds its week", () => {
    expect(to("/briefing/dev-tools/2026-12-07")).toBe("/explore?industry=dev-tools&since=week"); // this week
    expect(to("/briefing/dev-tools/2026-11-30")).toBe("/explore?industry=dev-tools"); // last week: this month
    expect(to("/briefing/dev-tools/2026-11-16")).toBe("/explore?industry=dev-tools"); // 26 days back: this month
    expect(to("/briefing/dev-tools/2026-11-09")).toBe("/explore?industry=dev-tools&since=any"); // 33 days back
    expect(to("/briefing/dev-tools/2025-06-02?mix=0,100")).toBe("/explore?industry=dev-tools&since=any&mix=0,100");
  });

  it("leave unknown industries and weeks alone, so they still 404", () => {
    expect(to("/briefing/cooking")).toBeUndefined();
    expect(to("/briefing/fintech/2026-12-08")).toBeUndefined(); // a Tuesday is not a week
    expect(to("/briefing/fintech/latest")).toBeUndefined();
    expect(to("/briefing/fintech/2026-12-07/extra")).toBeUndefined();
    expect(to("/briefing")).toBeUndefined();
  });
});

describe("time filters", () => {
  it("map the industry page's since to Explore's", () => {
    expect(sinceForTopList(null)).toBe("any");
    expect(sinceForTopList("any")).toBe("any");
    expect(sinceForTopList("month")).toBe("month");
    expect(sinceForTopList("week")).toBe("week");
    expect(sinceForTopList("new")).toBe("week");
    expect(sinceForTopList("year")).toBe("any");
  });

  it("reach back to the week's Monday", () => {
    expect(sinceForWeek("2026-12-07", now)).toBe("week");
    // on the Monday itself the current week starts today
    expect(sinceForWeek("2026-12-07", new Date("2026-12-07T00:30:00Z"))).toBe("week");
    // the week before is 7 days back from that Monday: still inside This week's window
    expect(sinceForWeek("2026-11-30", new Date("2026-12-07T00:30:00Z"))).toBe("week");
    expect(sinceForWeek("2026-11-30", now)).toBe("month");
    expect(sinceForWeek("2026-11-12", now)).toBe("month"); // exactly 30 days back
    expect(sinceForWeek("2026-11-11", now)).toBe("any");
  });
});

describe("search", () => {
  it("searches the same words on Explore, over all time as search did", () => {
    expect(to("/search?q=passkeys")).toBe("/explore?q=passkeys&since=any");
    expect(to("/search?q=agent+evals")).toBe("/explore?q=agent+evals&since=any");
    expect(to("/search?q=%20zero-knowledge%20proofs%20")).toBe("/explore?q=zero-knowledge+proofs&since=any");
    expect(to("/search?q=passkeys&mix=10,90")).toBe("/explore?q=passkeys&since=any&mix=10,90");
  });

  it("opens Explore on all time when there is nothing to search for", () => {
    expect(to("/search")).toBe("/explore?since=any");
    expect(to("/search?q=%20")).toBe("/explore?since=any");
  });
});

describe("Learn", () => {
  it("sends the index to Explore", () => {
    expect(to("/learn")).toBe("/explore");
    expect(to("/learn?mix=40,60")).toBe("/explore?mix=40,60");
  });

  it("sends a reading path to its paper's page", () => {
    expect(to("/learn/2412.01234")).toBe("/paper/2412.01234");
    expect(to("/learn/2412.01234v2")).toBe("/paper/2412.01234v2");
  });

  it("keeps an old-style id's slash, whether it came as / or %2F", () => {
    expect(to("/learn/cs/0501001")).toBe("/paper/cs/0501001");
    expect(to("/learn/cs%2F0501001")).toBe("/paper/cs/0501001");
    expect(to("/learn/math.AG%2F0601001")).toBe("/paper/math.AG/0601001");
  });
});

describe("other pages", () => {
  it("are left alone", () => {
    expect(to("/")).toBeUndefined();
    expect(to("/explore?industry=fintech")).toBeUndefined();
    expect(to("/paper/cs/0501001")).toBeUndefined();
    expect(to("/search/more")).toBeUndefined();
  });
});
