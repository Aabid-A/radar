import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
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
    await expect(joinWaitlist(store, "nope")).rejects.toThrow("Enter a valid email");
    await expect(joinWaitlist(store, "")).rejects.toThrow("Enter a valid email");
    await expect(joinWaitlist(store, "a b@example.com")).rejects.toThrow("Enter a valid email");
  });
});
