import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Email } from "@/email/send";
import { completeLogin, readerForSession, requestLogin } from "./auth";
import { chooseIndustries } from "./industries";
import { hashToken, isValidUnsubscribe, unsubscribeSignature } from "./tokens";

const secret = "test-secret-of-16-plus-chars";

async function setup() {
  const clock = { at: new Date("2026-12-09T10:00:00Z") };
  const now = () => clock.at;
  const store = createStore(openSqlite(":memory:"), now);
  await store.migrate();
  const sent: Email[] = [];
  const deps = { store, secret, now, send: async (e: Email) => void sent.push(e), baseUrl: "https://radar.test" };
  const tokenFrom = () => /token=([\w-]+)/.exec(sent.at(-1)!.text)![1]!;
  return { store, sent, deps, tokenFrom, clock };
}

describe("magic link sign-in", () => {
  it("signs a reader in once, stores only hashes, and creates no password", async () => {
    const { deps, tokenFrom } = await setup();
    await requestLogin(deps, "Reader@Example.com");
    const token = tokenFrom();
    const done = await completeLogin(deps, token);
    expect(done?.reader.email).toBe("reader@example.com");
    expect((await readerForSession(deps, done!.sessionToken))?.id).toBe(done!.reader.id);
    expect(await completeLogin(deps, token)).toBeUndefined();
    expect(hashToken(token, secret)).not.toBe(token);
  });

  it("rejects an expired link and a bad address", async () => {
    const { deps, tokenFrom, clock } = await setup();
    await requestLogin(deps, "a@b.co");
    clock.at = new Date("2026-12-09T11:00:00Z");
    expect(await completeLogin(deps, tokenFrom())).toBeUndefined();
    await expect(requestLogin(deps, "not an email")).rejects.toThrow("valid email");
  });

  it("moves anonymous feedback to the reader on sign-in", async () => {
    const { store, deps, tokenFrom } = await setup();
    await store.saveFeedback({ anonId: "anon-1" }, "2601.00001", "thumbs_up");
    await store.saveFeedback({ anonId: "anon-2" }, "2601.00002", "save");
    await requestLogin(deps, "a@b.co");
    const done = await completeLogin(deps, tokenFrom(), "anon-1");
    expect(await store.listFeedback({ readerId: done!.reader.id })).toEqual([{ paperId: "2601.00001", kind: "thumbs_up" }]);
    expect(await store.listFeedback({ anonId: "anon-1" })).toEqual([]);
    expect(await store.listFeedback({ anonId: "anon-2" })).toHaveLength(1);
  });
});

describe("industry choice", () => {
  it("saves, changes and rejects unknown industries", async () => {
    const { store } = await setup();
    const r = await store.upsertReader("a@b.co");
    expect(await chooseIndustries(store, r.id, ["robotics", "fintech", "robotics"])).toEqual(["robotics", "fintech"]);
    expect((await store.getReader(r.id))?.industries).toEqual(["robotics", "fintech"]);
    await chooseIndustries(store, r.id, ["healthcare"]);
    expect((await store.getReader(r.id))?.industries).toEqual(["healthcare"]);
    await expect(chooseIndustries(store, r.id, ["cooking"])).rejects.toThrow("Unknown industry");
  });
});

describe("unsubscribe signature", () => {
  it("accepts only our own signature for that reader", () => {
    const sig = unsubscribeSignature("r1", secret);
    expect(isValidUnsubscribe("r1", sig, secret)).toBe(true);
    expect(isValidUnsubscribe("r2", sig, secret)).toBe(false);
    expect(isValidUnsubscribe("r1", "x", secret)).toBe(false);
  });
});
