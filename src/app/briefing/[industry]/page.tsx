import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { INDUSTRY_LABELS } from "@/config/industries";
import { isIndustry } from "@/rank/rank";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

/** An industry's tab: its latest briefing, or a note that none is out yet. */
export default async function IndustryPage({ params }: { params: Promise<{ industry: string }> }) {
  const { industry } = await params;
  if (!isIndustry(industry)) notFound();
  const store = openStoreFromEnv();
  let latest: string | undefined;
  try {
    await store.migrate();
    [latest] = await store.listBriefingWeeks(industry);
  } finally {
    await store.close();
  }
  if (latest) redirect(`/briefing/${industry}/${latest}`);
  return (
    <main>
      <h1>{INDUSTRY_LABELS[industry]}</h1>
      <div className="notice">
        <h2>No briefing yet</h2>
        <p>The first {INDUSTRY_LABELS[industry]} briefing comes out after the next Monday run.</p>
        <p>
          <Link href="/account">Get it by email</Link>
        </p>
      </div>
    </main>
  );
}
