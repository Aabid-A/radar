import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { countNew, isNew, markTodayVisit, newCutoff, nextVisit, VISIT_GAP_MS } from "./visits";

const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 9, 0) + min * 60_000);
const iso = (min: number) => t(min).toISOString();

describe("visits", () => {
  it("marks nothing new on a first visit, nor on reloads during it", () => {
    expect(newCutoff(undefined, t(0))).toBeUndefined();
    const first = nextVisit(undefined, t(0));
    expect(first).toEqual({ seenBefore: null, lastSeen: iso(0) });
    expect(newCutoff(first, t(5))).toBeUndefined();
    expect(newCutoff(nextVisit(first, t(5)), t(20))).toBeUndefined();
  });

  it("marks what was judged after the previous visit ended, and keeps it during the next visit", () => {
    let v = nextVisit(undefined, t(0));
    v = nextVisit(v, t(10)); // a reload: the same visit
    // the next day: everything judged after the last view (minute 10) is new
    expect(newCutoff(v, t(24 * 60))).toBe(iso(10));
    v = nextVisit(v, t(24 * 60));
    expect(v).toEqual({ seenBefore: iso(10), lastSeen: iso(24 * 60) });
    // reloading and filtering during that visit keeps the same cutoff
    expect(newCutoff(v, t(24 * 60 + 5))).toBe(iso(10));
    v = nextVisit(v, t(24 * 60 + 5));
    expect(newCutoff(v, t(24 * 60 + 25))).toBe(iso(10));
  });

  it("starts a new visit only after a gap longer than VISIT_GAP_MS", () => {
    const v = { seenBefore: iso(-100), lastSeen: iso(0) };
    const gap = VISIT_GAP_MS / 60_000;
    expect(newCutoff(v, t(gap))).toBe(iso(-100));
    expect(newCutoff(v, t(gap + 1))).toBe(iso(0));
  });

  it("calls an item new only when judged after the cutoff", () => {
    expect(isNew(iso(5), iso(0))).toBe(true);
    expect(isNew(iso(0), iso(0))).toBe(false);
    expect(isNew(iso(5), undefined)).toBe(false);
    expect(isNew(undefined, iso(0))).toBe(false);
    expect(countNew([{ judgedAt: iso(5) }, { judgedAt: iso(-5) }, {}], iso(0))).toBe(1);
  });
});

describe("markTodayVisit", () => {
  it("records views per owner, keeping a visit going under the gap and starting a new one after it", async () => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const me = { readerId: "r1" };
    expect(await markTodayVisit(store, me, t(0))).toBeUndefined();
    expect(await store.getTodayVisit(me)).toEqual({ seenBefore: null, lastSeen: iso(0) });
    expect(await markTodayVisit(store, me, t(10))).toEqual({ seenBefore: null, lastSeen: iso(0) });
    await markTodayVisit(store, me, t(24 * 60));
    expect(await store.getTodayVisit(me)).toEqual({ seenBefore: iso(10), lastSeen: iso(24 * 60) });
    expect(await store.getTodayVisit({ anonId: "r1" })).toBeUndefined();
    expect((await store.listVisits(me)).size).toBe(0);
  });
});
