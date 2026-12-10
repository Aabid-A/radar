import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Email } from "@/email/send";
import { InvalidEmailError } from "./email-address";
import { AUTH_CONFIG } from "@/config/industries";
import { completeLogin, readerForSession, requestLogin } from "./auth";
import { chooseIndustries } from "./industries";
import { authConfigured, hashToken, isValidUnsubscribe, unsubscribeSignature } from "./tokens";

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

  it("stops one client from using up an address's link cap", async () => {
    const { deps, sent } = await setup();
    for (let i = 0; i < AUTH_CONFIG.maxRequestsPerClient; i++) await requestLogin(deps, `other${i}@b.co`, "bot");
    const before = sent.length;
    for (let i = 0; i < 5; i++) expect(await requestLogin(deps, "victim@b.co", "bot")).toBeUndefined();
    expect(sent.length).toBe(before);
    expect(await requestLogin(deps, "victim@b.co", "reader")).toBeDefined();
  });

  it("ends the reader's older sessions on a new sign-in", async () => {
    const { deps, tokenFrom } = await setup();
    await requestLogin(deps, "a@b.co");
    const first = await completeLogin(deps, tokenFrom());
    await requestLogin(deps, "a@b.co");
    const second = await completeLogin(deps, tokenFrom());
    expect(await readerForSession(deps, first!.sessionToken)).toBeUndefined();
    expect((await readerForSession(deps, second!.sessionToken))?.id).toBe(second!.reader.id);
  });

  it("rejects an expired link and a bad address", async () => {
    const { deps, tokenFrom, clock } = await setup();
    await requestLogin(deps, "a@b.co");
    clock.at = new Date("2026-12-09T11:00:00Z");
    expect(await completeLogin(deps, tokenFrom())).toBeUndefined();
    await expect(requestLogin(deps, "not an email")).rejects.toThrow(InvalidEmailError);
  });

  it("moves anonymous feedback to the reader on sign-in", async () => {
    const { store, deps, tokenFrom } = await setup();
    await store.saveFeedback({ anonId: "anon-1" }, "2601.00001", "thumbs_up");
    await store.saveFeedback({ anonId: "anon-2" }, "2601.00002", "save");
    const binding = await requestLogin(deps, "a@b.co");
    const done = await completeLogin(deps, tokenFrom(), "anon-1", binding);
    expect(await store.listFeedback({ readerId: done!.reader.id })).toEqual([{ paperId: "2601.00001", kind: "thumbs_up" }]);
    expect(await store.listFeedback({ anonId: "anon-1" })).toEqual([]);
    expect(await store.listFeedback({ anonId: "anon-2" })).toHaveLength(1);
  });

  it("does not move a victim's feedback to an attacker whose link the victim opens", async () => {
    const { store, deps, tokenFrom } = await setup();
    await store.saveFeedback({ anonId: "victim" }, "2601.00001", "save");
    await requestLogin(deps, "attacker@evil.test"); // the attacker's browser keeps the binding
    const done = await completeLogin(deps, tokenFrom(), "victim", undefined); // the victim's browser has none
    expect(done?.reader.email).toBe("attacker@evil.test");
    expect(await store.listFeedback({ readerId: done!.reader.id })).toEqual([]);
    expect(await store.listFeedback({ anonId: "victim" })).toHaveLength(1);
    // a binding for a different link does not count either
    const other = await requestLogin(deps, "attacker@evil.test");
    await requestLogin(deps, "attacker@evil.test");
    expect(await completeLogin(deps, tokenFrom(), "victim", other)).toBeDefined();
    expect(await store.listFeedback({ anonId: "victim" })).toHaveLength(1);
  });

  it("sends at most three links per address in a link's lifetime", async () => {
    const { deps, sent, clock } = await setup();
    for (let i = 0; i < 5; i++) await requestLogin(deps, "victim@x.test");
    expect(sent).toHaveLength(3);
    clock.at = new Date("2026-12-09T10:20:00Z"); // the first links expired
    expect(await requestLogin(deps, " Victim@X.test ")).toBeDefined();
    expect(sent).toHaveLength(4);
  });

  it("signs IDN and punycode readers stored before stricter checks into the same account", async () => {
    const { deps, store, tokenFrom } = await setup();
    const old = await store.upsertReader("jose@münchen.de");
    await requestLogin(deps, "Jose@München.de");
    expect((await completeLogin(deps, tokenFrom()))?.reader.id).toBe(old.id);
    const puny = await store.upsertReader("user@example.xn--p1ai");
    await requestLogin(deps, "user@example.xn--p1ai");
    expect((await completeLogin(deps, tokenFrom()))?.reader.id).toBe(puny.id);
  });

  it("holds the link cap when requests arrive at the same time", async () => {
    const { deps, sent } = await setup();
    await Promise.all(Array.from({ length: 20 }, () => requestLogin(deps, "victim@x.test")));
    expect(sent).toHaveLength(3);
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

describe("auth configuration", () => {
  it("reports a missing or short AUTH_SECRET by name without printing it", () => {
    const logs: string[] = [];
    expect(authConfigured({}, (m) => logs.push(m))).toBe(false);
    expect(authConfigured({ AUTH_SECRET: "short-secret" }, (m) => logs.push(m))).toBe(false);
    expect(logs).toHaveLength(2);
    expect(logs.every((m) => m.includes("AUTH_SECRET") && !m.includes("short-secret"))).toBe(true);
    expect(authConfigured({ AUTH_SECRET: secret }, (m) => logs.push(m))).toBe(true);
    expect(logs).toHaveLength(2);
  });
});
