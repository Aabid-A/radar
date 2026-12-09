import Link from "next/link";
import { openStoreFromEnv } from "@/store";

export const dynamic = "force-dynamic";

export default async function LearnIndex() {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const papers = (await store.listPapers()).slice(0, 30);
    return (
      <main>
        <h1>Get up to speed</h1>
        <p>Pick an item to read the papers it builds on, foundations first.</p>
        {papers.length === 0 ? (
          <p>No papers yet. Run the arXiv import first.</p>
        ) : (
          <ul>
            {papers.map((p) => (
              <li key={p.id}>
                <Link href={`/learn/${encodeURIComponent(p.id)}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    );
  } finally {
    await store.close();
  }
}
