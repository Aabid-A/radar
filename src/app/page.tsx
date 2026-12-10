import Link from "next/link";
import { INDUSTRY_LABELS } from "@/config/industries";
import { frontPage, type FrontEntry } from "@/rank/front";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

const HEADLINE = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial"],
  ["difficulty", "Difficulty"],
  ["barriers", "Barriers"],
] as const;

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
      <p className="label">Radar</p>
      <h1>A weekly research briefing for builders.</h1>
      <p className="lede">Ten papers a week for each industry, with the reasons behind every score.</p>
      <ul className="industries front">
        {entries.map(({ industry, week, top }) => (
          <li key={industry}>
            {top ? (
              <article>
                <p className="label">
                  {INDUSTRY_LABELS[industry]}, week of {week}
                </p>
                <h2>
                  <Link href={`/briefing/${industry}/${week}`}>{top.paper.title}</Link>
                </h2>
                <p className="scoreline">
                  {HEADLINE.map(([key, name]) => (
                    <span key={key}>
                      {name} {top.judged[key]} of 5
                    </span>
                  ))}
                </p>
                <p className="meta">{top.judged.opportunityReason}</p>
                <p className="meta">
                  <Link href={`/briefing/${industry}/${week}`}>Read the full briefing</Link>
                </p>
              </article>
            ) : (
              <span>{INDUSTRY_LABELS[industry]}: no briefing yet. The first one appears after the Monday run.</span>
            )}
          </li>
        ))}
      </ul>
      <p>
        <Link href="/waitlist">Join the waitlist</Link>
      </p>
      <p>
        <Link href="/account">Sign in to choose your industries and get the Monday email</Link>
      </p>
    </main>
  );
}
