import Link from "next/link";
import { openStoreFromEnv } from "@/store";
import { loadReadingPath } from "../reading-path";

export const dynamic = "force-dynamic";

export default async function ReadingPathPage({ params }: { params: Promise<{ paperId: string }> }) {
  const paperId = (await params).paperId;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const paper = (await store.listPapers()).find((p) => p.id === paperId);
    if (!paper) return <Message title="Not found">We don&apos;t have that paper.</Message>;
    const loaded = await loadReadingPath(store, paperId);
    if ("message" in loaded) return <Message title={paper.title}>{loaded.message}</Message>;
    const { path } = loaded;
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
