import Link from "next/link";
import { geminiAdapter } from "@/judge/model";
import { getReadingPath, ReadingPathError } from "@/learn/path";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

export default async function ReadingPathPage({ params }: { params: Promise<{ paperId: string }> }) {
  const paperId = (await params).paperId;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const paper = (await store.listPapers()).find((p) => p.id === paperId);
    if (!paper) return <Message title="Not found">We don&apos;t have that paper.</Message>;
    let path;
    try {
      path = await getReadingPath({ store, openAlex: createOpenAlexClient(), model: geminiAdapter(), paperId });
    } catch (e) {
      if (e instanceof ReadingPathError) return <Message title={paper.title}>{e.message}</Message>;
      console.error(e instanceof Error ? e.message : e);
      return <Message title={paper.title}>Could not build the reading path. Try again later.</Message>;
    }
    return (
      <main>
        <p><Link href="/learn">All items</Link></p>
        <h1>Get up to speed on: {paper.title}</h1>
        <ol className="path">
          {path.map((s) => (
            <li key={s.paperId}>
              <h2>{s.title} <span className="muted">({s.year})</span></h2>
              <p>{s.summary}</p>
              {s.questions.map((q, i) => (
                <details key={i}>
                  <summary>{q.question}</summary>
                  <p>{q.answer}</p>
                </details>
              ))}
            </li>
          ))}
        </ol>
      </main>
    );
  } finally {
    await store.close();
  }
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main>
      <p><Link href="/learn">All items</Link></p>
      <h1>{title}</h1>
      <p>{children}</p>
    </main>
  );
}
