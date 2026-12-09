import Link from "next/link";
import { openStoreFromEnv } from "@/store";
import { react } from "./actions";
import { feedbackOwner } from "./owner";

export const dynamic = "force-dynamic";

export default async function SavedPage() {
  const store = openStoreFromEnv();
  let saved: { id: string; title: string; url: string }[] = [];
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    if (owner) {
      const ids = new Set((await store.listFeedback(owner)).filter((f) => f.kind === "save").map((f) => f.paperId));
      saved = (await store.listPapers()).filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, title: p.title, url: p.absUrl }));
    }
  } finally {
    await store.close();
  }
  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / Saved
      </p>
      <h1>Saved items</h1>
      {saved.length === 0 ? (
        <p className="lede">Nothing saved yet. Use Save on an item in a briefing.</p>
      ) : (
        <ul className="saved">
          {saved.map((p) => (
            <li key={p.id}>
              <a href={p.url}>{p.title}</a>
              <form action={react}>
                <input type="hidden" name="paper" value={p.id} />
                <input type="hidden" name="kind" value="save" />
                <button type="submit" aria-label={`Remove ${p.title} from saved`}>Remove</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
