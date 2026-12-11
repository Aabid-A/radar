import Link from "next/link";
import { INDUSTRY_LABELS } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { frontPage, type FrontEntry } from "@/rank/front";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const store = openStoreFromEnv();
  let entries: FrontEntry[];
  try {
    await store.migrate();
    entries = await frontPage(store);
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
