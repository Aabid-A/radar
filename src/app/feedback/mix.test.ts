import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { PERSONAL_OWNER } from "./owner";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
const { readerMix } = await import("./mix");

async function open() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  return store;
}

describe("readerMix", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("in personal mode, ranks by the stored mix, and a link's mix becomes the stored one", async () => {
    vi.stubEnv("RADAR_MODE", "personal");
    const store = await open();
    expect(await readerMix(store, PERSONAL_OWNER, "/briefing/security", {})).toBeUndefined();
    await expect(readerMix(store, PERSONAL_OWNER, "/briefing/security", { mix: "92,10", since: "week" })).rejects.toThrow("redirect /briefing/security?since=week");
    expect(await readerMix(store, PERSONAL_OWNER, "/briefing/security", { since: "week" })).toEqual({ x: 92, y: 10 });
    // a broken mix in a link changes nothing, and is dropped from the link
    await expect(readerMix(store, PERSONAL_OWNER, "/", { mix: "nope" })).rejects.toThrow("redirect /");
    expect(await store.getMix(PERSONAL_OWNER)).toBe("92,10");
  });

  it("keeps Explore's filters when a link's mix is stored", async () => {
    vi.stubEnv("RADAR_MODE", "personal");
    const store = await open();
    await expect(readerMix(store, PERSONAL_OWNER, "/explore", { industry: "fintech", mix: "8,8", since: "any", limit: "40" })).rejects.toThrow(
      "redirect /explore?industry=fintech&since=any&limit=40",
    );
    expect(await readerMix(store, PERSONAL_OWNER, "/explore", { industry: "fintech" })).toEqual({ x: 8, y: 8 });
  });

  it("in hosted mode, ranks by the link and stores nothing", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    const store = await open();
    const browser = { anonId: "b1" };
    expect(await readerMix(store, browser, "/briefing/security", { mix: "92,10" })).toEqual({ x: 92, y: 10 });
    expect(await store.getMix(browser)).toBeUndefined();
  });
});
