import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { RankedItem } from "@/store/types";
import { buildMondayEmail, sendMissedMondayEmails, sendMondayEmails } from "./monday";
import { resendSender, type Email } from "./send";

const judged = { opportunity: 4, opportunityReason: "Newly possible <now>", commercial: 3, commercialReason: "c", difficulty: 2, difficultyReason: "d", barriers: 1, barriersReason: "b" };
const item = (n: number): RankedItem => ({
  rank: n,
  combined: 10 - n,
  paper: { id: `p${n}`, title: `Paper ${n}`, authors: ["A"], abstract: "x", categories: ["cs.RO"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: `https://arxiv.org/abs/p${n}`, pdfUrl: null },
  judged,
  citationCount: null,
  repos: [],
});

const week = "2026-12-07";
const secret = "test-secret-of-16-plus-chars";

async function setup() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.publishBriefing("robotics", week, [item(1), item(2)]);
  await store.publishBriefing("fintech", week, [item(1)]);
  return store;
}

describe("buildMondayEmail", () => {
  it("lists each briefing, escapes html and includes the unsubscribe link", async () => {
    const store = await setup();
    const briefings = [(await store.getBriefing("robotics", week))!];
    const mail = buildMondayEmail({ email: "a@b.co" }, briefings, { baseUrl: "https://radar.test", week, unsubscribeUrl: "https://radar.test/account/unsubscribe?x=1&y=2" });
    expect(mail.to).toBe("a@b.co");
    expect(mail.text).toContain("1. Paper 1");
    expect(mail.text).toContain("https://radar.test/briefing/robotics/2026-12-07");
    expect(mail.text).toContain("Unsubscribe: https://radar.test/account/unsubscribe?x=1&y=2");
    expect(mail.html).toContain("Newly possible &lt;now&gt;");
    expect(mail.html).toContain("x=1&amp;y=2");
  });
});

describe("sendMondayEmails", () => {
  it("sends one email per due reader with their industries, once per week, and skips unsubscribed", async () => {
    const store = await setup();
    const a = await store.upsertReader("a@b.co");
    await store.setIndustries(a.id, ["robotics", "fintech"]);
    const b = await store.upsertReader("b@b.co");
    await store.setIndustries(b.id, ["robotics"]);
    await store.unsubscribe(b.id);
    await store.upsertReader("c@b.co"); // no industries
    const sent: Email[] = [];
    const deps = { store, secret, baseUrl: "https://radar.test", send: async (e: Email) => void sent.push(e) };

    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("a@b.co");
    expect(sent[0]!.text).toContain("ROBOTICS");
    expect(sent[0]!.text).toContain("FINTECH");
    expect(sent[0]!.text).toMatch(/account\/unsubscribe\?reader=.+&sig=/);
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it("retries a failed send next run and skips readers with no briefing", async () => {
    const store = await setup();
    const a = await store.upsertReader("a@b.co");
    await store.setIndustries(a.id, ["healthcare"]);
    const d = await store.upsertReader("d@b.co");
    await store.setIndustries(d.id, ["robotics"]);
    let fail = true;
    const deps = {
      store,
      secret,
      baseUrl: "https://radar.test",
      send: async () => {
        if (fail) throw new Error("Email provider answered 500");
      },
    };
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 0, skipped: 1, failed: 1 });
    fail = false;
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 1, skipped: 1, failed: 0 });
  });
});

describe("sendMissedMondayEmails", () => {
  it("sends a missed week on the next run and nothing extra to readers who already got it", async () => {
    const store = await setup();
    const older = "2026-11-30";
    await store.publishBriefing("robotics", older, [item(1)]);
    const missed = await store.upsertReader("m@b.co");
    await store.setIndustries(missed.id, ["robotics"]);
    const got = await store.upsertReader("g@b.co");
    await store.setIndustries(got.id, ["robotics"]);
    await store.markEmailed(got.id, older);
    const sent: Email[] = [];
    const deps = { store, secret, baseUrl: "https://radar.test", send: async (e: Email) => void sent.push(e) };

    expect(await sendMissedMondayEmails(deps, [older, week])).toEqual({ sent: 3, skipped: 0, failed: 0 });
    expect(sent.map((e) => `${e.to} ${e.subject.slice(-10)}`).sort()).toEqual(["m@b.co 2026-11-30", "m@b.co 2026-12-07", "g@b.co 2026-12-07"].sort());
    expect(await sendMissedMondayEmails(deps, [older, week])).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });
});

describe("resendSender", () => {
  it("reads the key from env, posts the email and never puts the key in errors", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("{}", { status: 200 }))) as unknown as typeof fetch;
    const env = { EMAIL_API_KEY: "key-123", EMAIL_FROM: "Radar <radar@example.com>" };
    await resendSender(env, ok)({ to: "a@b.co", subject: "s", text: "t", html: "h" });
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(calls[0]!.init.body)).to).toEqual(["a@b.co"]);

    const bad = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    await expect(resendSender(env, bad)({ to: "a@b.co", subject: "s", text: "t", html: "h" })).rejects.toThrow(/^Email provider answered 401$/);
    expect(() => resendSender({}, ok)).toThrow("EMAIL_API_KEY");
  });
});
