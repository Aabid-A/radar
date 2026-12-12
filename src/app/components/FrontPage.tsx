import Link from "next/link";
import { INDUSTRY_LABELS } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { frontPage, type FrontEntry } from "@/rank/front";
import { openStoreFromEnv } from "@/store";
import { feedbackOwner } from "@/app/feedback/owner";
import { newCutoff } from "@/rank/visits";

/**
 * The industry overview: each industry's top pick and what's new there. Hosted mode's front page, and Explore
 * in personal mode until Explore gets its own page (#90).
 */
export async function FrontPage() {
  const store = openStoreFromEnv();
  let entries: FrontEntry[];
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    const cutoffs = new Map<string, string>();
    if (owner) {
      const now = new Date();
      for (const [industry, visit] of await store.listVisits(owner)) {
        const cutoff = newCutoff(visit, now);
        if (cutoff !== undefined) cutoffs.set(industry, cutoff);
      }
    }
    entries = await frontPage(store, cutoffs);
  } finally {
    await store.close();
  }
  return (
    <main>
      {isPersonal() ? (
        <section className="hero">
          <h1>The research worth building on.</h1>
          <p className="lede">
            Radar reads new papers every day, picks the ones a small team could turn into a product, and learns from what you rate.
          </p>
        </section>
      ) : (
        <section className="hero">
          <h1>The research worth building on, every Monday.</h1>
          <p className="lede">
            Radar reads each week&apos;s new papers and picks the ten a small team could turn into a product, with the reasons for every
            pick.
          </p>
          <p className="hero-actions">
            <Link className="button button-primary" href="/account">
              Get the Monday email
            </Link>
            <Link href="/waitlist">or join the waitlist</Link>
          </p>
        </section>
      )}

      <section aria-labelledby="this-week">
        <h2 id="this-week" className="label">
          Top picks
        </h2>
        <ul className="sector-grid">
          {entries.map((entry) => (
            <li key={entry.industry} className="sector-card">
              <p className="sector-name">{INDUSTRY_LABELS[entry.industry]}</p>
              {entry.newCount !== undefined && entry.newCount > 0 && (
                <p className="sector-new">
                  <Link href={`/briefing/${entry.industry}?since=new`}>{entry.newCount} new since your last visit</Link>
                </p>
              )}
              {entry.top ? (
                <>
                  <h3>
                    <Link href={`/briefing/${entry.industry}`} className="card-link">
                      {entry.top.paper.title}
                    </Link>
                  </h3>
                  <p className="meta">{entry.top.judged.opportunityReason}</p>
                  <p className="sector-foot meta">
                    <span aria-hidden="true">See the top ten →</span>
                  </p>
                </>
              ) : (
                <p className="meta">{isPersonal() ? "No papers yet: run npm run update to fetch some." : "The first papers appear after the next daily run."}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
