import { openStoreFromEnv } from "@/store";
import { MAX_NOTE_LENGTH, type Saved, type SavedStatus } from "@/store/types";
import { react, updateSaved } from "./actions";
import { feedbackOwner } from "./owner";

export const dynamic = "force-dynamic";

/** The groups in the order they show, each with what it means for the reader. */
const GROUPS: { status: SavedStatus; heading: string; hint: string }[] = [
  { status: "building", heading: "Building", hint: "Ideas you are working on." },
  { status: "exploring", heading: "Exploring", hint: "Saved to look into." },
  { status: "dropped", heading: "Dropped", hint: "Kept for reference. These no longer count toward your taste." },
];

const STATUS_LABEL: Record<SavedStatus, string> = { building: "Building", exploring: "Exploring", dropped: "Dropped" };

export default async function SavedPage() {
  const store = openStoreFromEnv();
  let saved: Saved[] = [];
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, false);
    if (owner) saved = await store.listSaved(owner);
  } finally {
    await store.close();
  }
  return (
    <main>
      <h1>Saved items</h1>
      {saved.length === 0 ? (
        <p className="lede">Nothing saved yet. Use Save on an item in a briefing.</p>
      ) : (
        GROUPS.map(({ status, heading, hint }) => {
          const group = saved.filter((s) => s.status === status);
          if (group.length === 0) return null;
          return (
            <section key={status} className="saved-group" aria-labelledby={`saved-${status}`}>
              <h2 id={`saved-${status}`}>
                {heading} <span className="count">{group.length}</span>
              </h2>
              <p className="meta">{hint}</p>
              <ul className="saved">
                {group.map((s) => (
                  <SavedEntry key={s.paper.id} saved={s} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </main>
  );
}

function SavedEntry({ saved: { paper, note, status } }: { saved: Saved }) {
  const noteId = `note-${paper.id}`;
  const statusId = `status-${paper.id}`;
  return (
    <li>
      <div className="saved-head">
        <a href={paper.absUrl}>{paper.title}</a>
        <form action={react}>
          <input type="hidden" name="paper" value={paper.id} />
          <input type="hidden" name="kind" value="save" />
          <button type="submit" aria-label={`Remove ${paper.title} from saved`}>Remove</button>
        </form>
      </div>
      {note && <p className="saved-note">{note}</p>}
      <details className="saved-edit">
        <summary>{note ? "Edit note or status" : "Add a note or change status"}</summary>
        <form action={updateSaved} className="stack">
          <input type="hidden" name="paper" value={paper.id} />
          <label htmlFor={noteId}>Note</label>
          <textarea id={noteId} name="note" defaultValue={note} maxLength={MAX_NOTE_LENGTH} rows={4} />
          <label htmlFor={statusId}>Status</label>
          <select id={statusId} name="status" defaultValue={status}>
            {(Object.keys(STATUS_LABEL) as SavedStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
          <button type="submit">Keep</button>
        </form>
      </details>
    </li>
  );
}
