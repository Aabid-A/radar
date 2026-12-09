import Link from "next/link";
import { INDUSTRIES, INDUSTRY_LABELS, type Industry } from "@/config/industries";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const store = openStoreFromEnv();
  const latest = new Map<Industry, string | undefined>();
  try {
    await store.migrate();
    for (const industry of Object.keys(INDUSTRIES) as Industry[]) latest.set(industry, (await store.listBriefingWeeks(industry))[0]);
  } finally {
    await store.close();
  }
  return (
    <main>
      <p className="label">Radar</p>
      <h1>A weekly research briefing for builders.</h1>
      <p className="lede">Ten papers a week for each industry, with the reasons behind every score.</p>
      <ul className="industries">
        {[...latest].map(([industry, week]) => (
          <li key={industry}>
            {week ? (
              <Link href={`/briefing/${industry}/${week}`}>{INDUSTRY_LABELS[industry]}, week of {week}</Link>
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
