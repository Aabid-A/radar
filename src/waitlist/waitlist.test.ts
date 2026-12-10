import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { InvalidEmailError } from "@/auth/email-address";
import { WAITLIST_CONFIG } from "@/config/industries";
import { joinWaitlist } from "./waitlist";

async function freshStore() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  return store;
}

describe("joinWaitlist", () => {
  it("stores a new address", async () => {
    const store = await freshStore();
    expect(await joinWaitlist(store, "ada@example.com")).toBe("joined");
  });

  it("de-duplicates, ignoring case and spaces", async () => {
    const store = await freshStore();
    await joinWaitlist(store, "ada@example.com");
    expect(await joinWaitlist(store, "  Ada@Example.com ")).toBe("already");
  });

  it("rejects things that are not emails", async () => {
    const store = await freshStore();
    await expect(joinWaitlist(store, "nope")).rejects.toThrow(InvalidEmailError);
    await expect(joinWaitlist(store, "")).rejects.toThrow(InvalidEmailError);
    await expect(joinWaitlist(store, "a b@example.com")).rejects.toThrow(InvalidEmailError);
  });

  it("rejects look-alike, invisible and malformed addresses", async () => {
    const store = await freshStore();
    for (const bad of ["ada@example.com.", "ａｄａ＠example.com".replace("ａｄａ", "ádá"), "<b>x</b>@example.com", "ada@@example.com", "ada@example"]) {
      await expect(joinWaitlist(store, bad)).rejects.toThrow(InvalidEmailError);
    }
  });

  it("treats full-width and zero-width variants as the same address", async () => {
    const store = await freshStore();
    await joinWaitlist(store, "ada@example.com");
    expect(await joinWaitlist(store, "ａｄａ@example.com")).toBe("already");
    expect(await joinWaitlist(store, "a\u200Bda@example.com")).toBe("already");
    for (const hidden of ["\u00AD", "\uFE0F", "\u034F"]) {
      await expect(joinWaitlist(store, `ada@exam${hidden}ple.com`)).rejects.toThrow(InvalidEmailError);
    }
  });

  it("asks people to wait once the list grows too fast", async () => {
    const store = await freshStore();
    for (let i = 0; i < WAITLIST_CONFIG.maxJoinsPerWindow; i++) await joinWaitlist(store, `p${i}@example.com`);
    expect(await joinWaitlist(store, "late@example.com")).toBe("busy");
    const later = new Date(Date.now() + WAITLIST_CONFIG.windowMs + 1000);
    expect(await joinWaitlist(store, "late@example.com", later)).toBe("joined");
  });

  it("holds the cap when joins arrive at the same time", async () => {
    const store = await freshStore();
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => joinWaitlist(store, `p${i}@example.com`)));
    expect(results.filter((r) => r === "joined")).toHaveLength(WAITLIST_CONFIG.maxJoinsPerWindow);
  });

  it("accepts every valid address an existing reader may have", async () => {
    const store = await freshStore();
    for (const ok of ["o'brien@example.com", "a+tag@example.co.uk", "user@example.xn--p1ai", "jose@münchen.de"]) {
      expect(await joinWaitlist(store, ok)).toBe("joined");
    }
    expect(await joinWaitlist(store, "Jose@München.de")).toBe("already");
  });
});

describe("per-client cap", () => {
  it("stops one client without using up the site-wide cap", async () => {
    const store = await freshStore();
    const now = new Date();
    for (let i = 0; i < WAITLIST_CONFIG.maxAttemptsPerClient + 20; i++) await joinWaitlist(store, `bot${i}@example.com`, now, "bot");
    expect(await joinWaitlist(store, "late@example.com", now, "bot")).toBe("busy");
    expect(await joinWaitlist(store, "real@example.com", now, "visitor")).toBe("joined");
  });
});
