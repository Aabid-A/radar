import { INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { listNames, retiredChoices } from "@/auth/industries";
import { unsubscribeSignature } from "@/auth/tokens";
import { boostRanked, isIndustry } from "@/rank/rank";
import { hasTaste, personalBoost, type Taste } from "@/rank/similar";
import type { Briefing, Reader, Store } from "@/store/types";
import type { Email, EmailSender } from "./send";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const unsubscribeLink = (baseUrl: string, readerId: string, secret: string): string =>
  `${baseUrl}/account/unsubscribe?reader=${encodeURIComponent(readerId)}&sig=${unsubscribeSignature(readerId, secret)}`;

/**
 * One email: the briefing of each of the reader's industries, top items only. If some of
 * their industries are no longer covered (`retired`, by name), it says so first; with no
 * briefings it is only that notice.
 */
export function buildMondayEmail(
  reader: Pick<Reader, "email">,
  briefings: Briefing[],
  opts: { baseUrl: string; unsubscribeUrl: string; week: string; retired?: readonly string[]; ratings?: number },
): Email {
  const retired = opts.retired ?? [];
  const noticeOnly = briefings.length === 0;
  const text: string[] = noticeOnly ? [] : [`Your Radar briefings for the week of ${opts.week}`, ""];
  const html: string[] = noticeOnly ? [] : [`<h1>Your Radar briefings</h1><p>Week of ${esc(opts.week)}</p>`];
  if (retired.length > 0) {
    const names = listNames(retired);
    const account = `${opts.baseUrl}/account`;
    const notice = `Radar no longer covers ${names}, so ${retired.length > 1 ? "they are" : "it is"} no longer in your Monday email. Pick other industries: ${account}`;
    text.push(notice, "");
    html.push(
      `<p>Radar no longer covers ${esc(names)}, so ${retired.length > 1 ? "they are" : "it is"} no longer in your Monday email. <a href="${esc(account)}">Pick other industries</a>.</p>`,
    );
  }
  if (!noticeOnly && opts.ratings) {
    const note = `Ranked for you, using the ${opts.ratings === 1 ? "paper" : `${opts.ratings} papers`} you rated. Papers like the ones you liked move up.`;
    text.push(note, "");
    html.push(`<p>${esc(note)}</p>`);
  }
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
    subject: noticeOnly ? `Radar no longer covers ${listNames(retired)}` : `Radar: your briefings for the week of ${opts.week}`,
    text: text.join("\n"),
    html: `<!doctype html><html><body style="font-family:Georgia,serif;max-width:40rem;margin:0 auto;padding:1rem">${html.join("")}</body></html>`,
  };
}

/**
 * A briefing ranked for one reader (ADR 0006): its frozen items and candidates, re-ranked with
 * the reader's personal boost. With no ratings it is the briefing as published.
 */
export function personalBriefing(b: Briefing, taste: Taste): Briefing {
  if (!hasTaste(taste)) return b;
  const pool = [...b.items, ...b.candidates];
  return { ...b, items: boostRanked(pool, personalBoost(pool.map((i) => i.paper), taste), b.items.length) };
}

/** Send this week's email to every reader who is due one. A failed send is reported and retried by the next run. */
export async function sendMondayEmails(
  deps: { store: Store; send: EmailSender; baseUrl: string; secret: string },
  week: string,
): Promise<{ sent: number; skipped: number; failed: number }> {
  await deps.store.migrate();
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const reader of await deps.store.listReadersToEmail(week)) {
    const current = reader.industries.filter(isIndustry);
    const retired = retiredChoices(reader.industries);
    const taste = await deps.store.listTaste({ readerId: reader.id });
    const briefings: Briefing[] = [];
    for (const industry of current) {
      const b = await deps.store.getBriefing(industry, week);
      if (b) briefings.push(personalBriefing(b, taste));
    }
    // Nothing to send this week, unless every industry they chose is gone: then they get the notice alone.
    if (briefings.length === 0 && (retired.length === 0 || current.length > 0)) {
      out.skipped++;
      continue;
    }
    try {
      await deps.send(buildMondayEmail(reader, briefings, { baseUrl: deps.baseUrl, week, retired, ratings: taste.liked.length + taste.disliked.length, unsubscribeUrl: unsubscribeLink(deps.baseUrl, reader.id, deps.secret) }));
      await deps.store.markEmailed(reader.id, week);
      // Told once: remove the dropped industries, so the notice doesn't repeat. The email is
      // already sent, so a failure here is only logged; the notice then repeats next week.
      if (retired.length > 0) {
        await deps.store.dropIndustries(reader.id, reader.industries.filter((i) => !isIndustry(i))).catch((e: unknown) =>
          console.error(`Removing dropped industries for reader ${reader.id} failed: ${e instanceof Error ? e.message : "unknown error"}`),
        );
      }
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
