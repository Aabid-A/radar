import { INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { unsubscribeSignature } from "@/auth/tokens";
import { isIndustry } from "@/rank/rank";
import type { Briefing, Reader, Store } from "@/store/types";
import type { Email, EmailSender } from "./send";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const unsubscribeLink = (baseUrl: string, readerId: string, secret: string): string =>
  `${baseUrl}/account/unsubscribe?reader=${encodeURIComponent(readerId)}&sig=${unsubscribeSignature(readerId, secret)}`;

/** One email: the briefing of each of the reader's industries, top items only. */
export function buildMondayEmail(
  reader: Pick<Reader, "email">,
  briefings: Briefing[],
  opts: { baseUrl: string; unsubscribeUrl: string; week: string },
): Email {
  const text: string[] = [`Your Radar briefings for the week of ${opts.week}`, ""];
  const html: string[] = [`<h1>Your Radar briefings</h1><p>Week of ${esc(opts.week)}</p>`];
  for (const b of briefings) {
    const label = INDUSTRY_LABELS[b.industry as Industry] ?? b.industry;
    const page = `${opts.baseUrl}/briefing/${b.industry}/${b.week}`;
    text.push(label.toUpperCase(), page, "");
    html.push(`<h2><a href="${page}">${esc(label)}</a></h2><ol>`);
    for (const i of b.items.slice(0, RANK_CONFIG.briefingSize)) {
      const o = i.judged;
      text.push(`${i.rank}. ${i.paper.title}`, `   ${i.paper.absUrl}`, `   ${o.opportunityReason}`, "");
      html.push(`<li><a href="${esc(i.paper.absUrl)}">${esc(i.paper.title)}</a><br>${esc(o.opportunityReason)}</li>`);
    }
    html.push("</ol>");
  }
  text.push("Unsubscribe: " + opts.unsubscribeUrl);
  html.push(`<p><a href="${esc(opts.unsubscribeUrl)}">Unsubscribe</a></p>`);
  return {
    to: reader.email,
    subject: `Radar: your briefings for the week of ${opts.week}`,
    text: text.join("\n"),
    html: `<!doctype html><html><body style="font-family:Georgia,serif;max-width:40rem;margin:0 auto;padding:1rem">${html.join("")}</body></html>`,
  };
}

/** Send this week's email to every reader who is due one. A failed send is reported and retried by the next run. */
export async function sendMondayEmails(
  deps: { store: Store; send: EmailSender; baseUrl: string; secret: string },
  week: string,
): Promise<{ sent: number; skipped: number; failed: number }> {
  await deps.store.migrate();
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const reader of await deps.store.listReadersToEmail(week)) {
    const briefings: Briefing[] = [];
    for (const industry of reader.industries.filter(isIndustry)) {
      const b = await deps.store.getBriefing(industry, week);
      if (b) briefings.push(b);
    }
    if (briefings.length === 0) {
      out.skipped++;
      continue;
    }
    try {
      await deps.send(buildMondayEmail(reader, briefings, { baseUrl: deps.baseUrl, week, unsubscribeUrl: unsubscribeLink(deps.baseUrl, reader.id, deps.secret) }));
      await deps.store.markEmailed(reader.id, week);
      out.sent++;
    } catch (e) {
      out.failed++;
      console.error(`Email to reader ${reader.id} failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }
  return out;
}

/** Send each of the given weeks, oldest first. A week whose email was missed goes out on the next run; readers already sent a week are skipped. */
export async function sendMissedMondayEmails(
  deps: { store: Store; send: EmailSender; baseUrl: string; secret: string },
  weeks: string[],
): Promise<{ sent: number; skipped: number; failed: number }> {
  const total = { sent: 0, skipped: 0, failed: 0 };
  for (const week of [...weeks].sort()) {
    const r = await sendMondayEmails(deps, week);
    total.sent += r.sent;
    total.skipped += r.skipped;
    total.failed += r.failed;
  }
  return total;
}
