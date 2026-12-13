import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { RankedItem } from "@/store/types";
import { buildMondayEmail, sendMissedMondayEmails, sendMondayEmails } from "./monday";
import { resendSender, type Email } from "./send";

const judged = { opportunity: 4, opportunityReason: "Newly possible <now>", commercial: 3, commercialReason: "c", difficulty: 2, difficultyReason: "d", barriers: 1, barriersReason: "b" , scale: 5 as const};
const item = (n: number): RankedItem => ({
  rank: n,
  combined: 10 - n,
  paper: { id: `p${n}`, title: `Paper ${n}`, authors: ["A"], abstract: "x", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: `https://arxiv.org/abs/p${n}`, pdfUrl: null },
  judged,
  citationCount: null,
  repos: [],
});

const week = "2026-12-07";
const secret = "test-secret-of-16-plus-chars";

async function setup() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.publishBriefing("security", week, [item(1), item(2)]);
  await store.publishBriefing("fintech", week, [item(1)]);
  return store;
}

describe("buildMondayEmail", () => {
  it("lists each briefing, escapes html and includes the unsubscribe link", async () => {
    const store = await setup();
    const briefings = [(await store.getBriefing("security", week))!];
    const mail = buildMondayEmail({ email: "a@b.co" }, briefings, { baseUrl: "https://radar.test", week, unsubscribeUrl: "https://radar.test/account/unsubscribe?x=1&y=2" });
    expect(mail.to).toBe("a@b.co");
    expect(mail.text).toContain("1. Paper 1");
    expect(mail.text).toContain("https://radar.test/briefing/security/2026-12-07");
    expect(mail.text).toContain("Unsubscribe: https://radar.test/account/unsubscribe?x=1&y=2");
    expect(mail.html).toContain("Newly possible &lt;now&gt;");
    expect(mail.html).toContain("x=1&amp;y=2");
  });
});

describe("sendMondayEmails", () => {
  it("sends one email per due reader with their industries, once per week, and skips unsubscribed", async () => {
    const store = await setup();
    const a = await store.upsertReader("a@b.co");
    await store.setIndustries(a.id, ["security", "fintech"]);
    const b = await store.upsertReader("b@b.co");
    await store.setIndustries(b.id, ["security"]);
    await store.unsubscribe(b.id);
    await store.upsertReader("c@b.co"); // no industries
    const sent: Email[] = [];
    const deps = { store, secret, baseUrl: "https://radar.test", send: async (e: Email) => void sent.push(e) };

    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("a@b.co");
    expect(sent[0]!.text).toContain("SECURITY");
    expect(sent[0]!.text).toContain("FINTECH");
    expect(sent[0]!.text).toMatch(/account\/unsubscribe\?reader=.+&sig=/);
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it("retries a failed send next run and skips readers with no briefing", async () => {
    const store = await setup();
    const a = await store.upsertReader("a@b.co");
    await store.setIndustries(a.id, ["dev-tools"]);
    const d = await store.upsertReader("d@b.co");
    await store.setIndustries(d.id, ["security"]);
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
  it("tells readers once about industries Radar no longer covers", async () => {
    const store = await setup();
    const mixed = await store.upsertReader("mixed@b.co");
    await store.setIndustries(mixed.id, ["robotics", "security"]);
    const gone = await store.upsertReader("gone@b.co");
    await store.setIndustries(gone.id, ["robotics", "healthcare"]);
    const waiting = await store.upsertReader("waiting@b.co");
    await store.setIndustries(waiting.id, ["robotics", "dev-tools"]); // dev-tools has no briefing this week
    const sent: Email[] = [];
    const deps = { store, secret, baseUrl: "https://radar.test", send: async (e: Email) => void sent.push(e) };

    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 2, skipped: 1, failed: 0 });
    const to = (who: string) => sent.find((e) => e.to === who)!;
    expect(to("mixed@b.co").text).toContain("Radar no longer covers Robotics, so it is no longer in your Monday email. Pick other industries: https://radar.test/account");
    expect(to("mixed@b.co").text).toContain("SECURITY");
    expect(to("gone@b.co").subject).toBe("Radar no longer covers Robotics and Healthcare");
    expect(to("gone@b.co").text).not.toContain("Your Radar briefings");
    expect(to("gone@b.co").text).toMatch(/Unsubscribe: .+account\/unsubscribe/);
    // Told once: the dropped industries are removed, so next week brings no notice.
    expect((await store.getReader(mixed.id))?.industries).toEqual(["security"]);
    expect((await store.getReader(gone.id))?.industries).toEqual([]);
    expect((await store.getReader(waiting.id))?.industries).toEqual(["robotics", "dev-tools"]);

    const next = "2026-12-14";
    await store.publishBriefing("security", next, [item(1)]);
    sent.length = 0;
    expect(await sendMondayEmails(deps, next)).toEqual({ sent: 1, skipped: 1, failed: 0 });
    expect(sent.map((e) => e.to)).toEqual(["mixed@b.co"]);
    expect(sent[0]!.text).not.toContain("no longer covers");
  });

  it("keeps an unsubscribe or a new choice made while the run was going, removing only the dropped industries", async () => {
    const store = await setup();
    const quits = await store.upsertReader("quits@b.co");
    await store.setIndustries(quits.id, ["robotics", "security"]);
    const changes = await store.upsertReader("changes@b.co");
    await store.setIndustries(changes.id, ["robotics", "security"]);
    const deps = {
      store, secret, baseUrl: "https://radar.test",
      // Stand-ins for the reader acting between the list being read and their email going out.
      send: async (e: Email) => {
        if (e.to === "quits@b.co") await store.unsubscribe(quits.id);
        if (e.to === "changes@b.co") await store.setIndustries(changes.id, ["robotics", "security", "fintech"]);
      },
    };
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 2, skipped: 0, failed: 0 });
    expect(await store.getReader(quits.id)).toMatchObject({ unsubscribed: true, industries: ["security"] });
    expect((await store.getReader(changes.id))?.industries).toEqual(["security", "fintech"]);
  });

  it("keeps the dropped industries when the notice fails to send, to try again", async () => {
    const store = await setup();
    const gone = await store.upsertReader("gone@b.co");
    await store.setIndustries(gone.id, ["robotics"]);
    const deps = { store, secret, baseUrl: "https://radar.test", send: async () => { throw new Error("Email provider answered 500"); } };
    expect(await sendMondayEmails(deps, week)).toEqual({ sent: 0, skipped: 0, failed: 1 });
    expect((await store.getReader(gone.id))?.industries).toEqual(["robotics"]);
  });
});

describe("sendMissedMondayEmails", () => {
  it("sends a missed week on the next run and nothing extra to readers who already got it", async () => {
    const store = await setup();
    const older = "2026-11-30";
    await store.publishBriefing("security", older, [item(1)]);
    const missed = await store.upsertReader("m@b.co");
    await store.setIndustries(missed.id, ["security"]);
    const got = await store.upsertReader("g@b.co");
    await store.setIndustries(got.id, ["security"]);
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

describe("personal ranking in the Monday email (ADR 0006)", () => {
  // Ten official items about databases, ranked 1..10, and a candidate at #11 about prompt injection.
  const db = (n: number): RankedItem => ({ ...item(n), paper: { ...item(n).paper, title: `Query planner study ${n}`, abstract: `Join ordering for database ${n} workloads.` } });
  const pi: RankedItem = { ...item(11), paper: { ...item(11).paper, id: "pi", title: "Prompt injection filters for browser agents", abstract: "Browser agents act on prompt injection hidden in pages." } };
  const old = { ...item(99).paper, id: "old", title: "Prompt injection attacks on browser agents", abstract: "We catalogue prompt injection payloads that browser agents follow." };

  async function withReader(kind?: string, injectionAt = 11, rated = ["old"]) {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers([old, pi.paper]);
    // the prompt-injection paper takes rank `injectionAt`; database papers fill the other places
    const at = (n: number): RankedItem => (n === injectionAt ? { ...pi, rank: n, combined: 10 - n } : db(n));
    await store.publishBriefing("security", week, Array.from({ length: 10 }, (_, n) => at(n + 1)), [at(11)]);
    const r = await store.upsertReader("a@b.co");
    await store.setIndustries(r.id, ["security"]);
    if (kind) for (const id of rated) await store.saveFeedback({ readerId: r.id }, id, kind);
    const sent: Email[] = [];
    await sendMondayEmails({ store, secret, baseUrl: "https://radar.test", send: async (e: Email) => void sent.push(e) }, week);
    return sent[0]!.text;
  }
  const rankOf = (text: string, title: string) => text.split("\n").find((l) => l.includes(title))?.split(".")[0];

  // Each rank is 1 point apart here and a close match gains up to personalWeight, so #11 can climb into the ten.
  it("a thumbs-up on a paper brings a similar new paper into the reader's ten", async () => {
    const text = await withReader("thumbs_up");
    expect(Number(rankOf(text, "Prompt injection filters"))).toBeLessThanOrEqual(10);
    expect(text).toContain("Ranked for you, using the paper you rated.");
  });

  it("a save counts as a like", async () => {
    expect(Number(rankOf(await withReader("save"), "Prompt injection filters"))).toBeLessThanOrEqual(10);
  });

  it("a saved paper isn't lifted by its own save or by a similar saved paper (#136)", async () => {
    expect(rankOf(await withReader("save", 11, ["old", "pi"]), "Prompt injection filters")).toBeUndefined();
  });

  it("a thumbs-down on a paper pushes a similar one down or out of the reader's ten", async () => {
    expect(rankOf(await withReader(undefined, 5), "Prompt injection filters")).toBe("5");
    const text = await withReader("thumbs_down", 5);
    const down = rankOf(text, "Prompt injection filters");
    expect(down === undefined || Number(down) > 5).toBe(true); // lower, or out of the ten
    // still a full ten: the paper fell, it didn't go missing
    expect(text.split("\n").filter((l) => /^\d+\. /.test(l))).toHaveLength(10);
    if (down === undefined) expect(text).toContain("Query planner study 11");
  });

  it("with no ratings the email has the published order", async () => {
    const none = await withReader();
    expect(none.split("\n").filter((l) => /^\d+\. /.test(l))).toEqual(Array.from({ length: 10 }, (_, n) => `${n + 1}. Query planner study ${n + 1}`));
    expect(none).not.toContain("Ranked for you");
  });
});
