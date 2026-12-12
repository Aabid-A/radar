import Link from "next/link";
import { INDUSTRY_LABELS } from "@/config/industries";
import { industriesOf } from "@/rank/search";
import { openStoreFromEnv } from "@/store";
import { MAX_NOTE_LENGTH, SAVED_STATUSES, type Saved, type SavedStatus } from "@/store/types";
import { react, updateSaved } from "./actions";
import { feedbackOwner } from "./owner";

export const dynamic = "force-dynamic";

/** Each status's name, what it means for the reader, and the button that moves a paper out of it. */
const STATUS: Record<SavedStatus, { label: string; hint: string; move: { to: SavedStatus; label: string } }> = {
  building: { label: "Building", hint: "Ideas you are working on.", move: { to: "exploring", label: "Move to Exploring" } },
  exploring: { label: "Exploring", hint: "Saved to look into.", move: { to: "building", label: "Start building" } },
  dropped: {
    label: "Dropped",
    hint: "Kept for reference. These no longer count toward your taste.",
    move: { to: "exploring", label: "Move to Exploring" },
  },
};

/** The groups always shown once anything is saved; Dropped shows only when it holds a paper. */
const MAIN_GROUPS: SavedStatus[] = ["building", "exploring"];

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
  const dropped = saved.filter((s) => s.status === "dropped");
  const groups = dropped.length > 0 ? [...MAIN_GROUPS, "dropped" as const] : MAIN_GROUPS;
  return (
    <main className="saved-page">
      <p className="label">Your workspace</p>
      <h1>Saved</h1>
      {saved.length === 0 ? (
        <p className="lede">Nothing saved yet. Press Save on a paper to keep it here, with a note if you like.</p>
      ) : (
        groups.map((status) => {
          const { label, hint } = STATUS[status];
          const group = saved.filter((s) => s.status === status);
          return (
            <section key={status} className="saved-group" aria-labelledby={`saved-${status}`}>
              <h2 id={`saved-${status}`}>
                {label} <span className="count">{group.length}</span>
              </h2>
              <p className="meta">{hint}</p>
              {group.length === 0 ? (
                <p className="saved-empty">Nothing here yet.</p>
              ) : (
                <ul className="saved">
                  {group.map((s) => (
                    <SavedEntry key={s.paper.id} saved={s} />
                  ))}
                </ul>
              )}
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
  const industries = industriesOf(paper.categories);
  const move = STATUS[status].move;
  return (
    <li className="saved-entry">
      {industries.length > 0 && <p className="label">{industries.map((i) => INDUSTRY_LABELS[i]).join(" · ")}</p>}
      <h3 className="saved-title">
        <Link href={`/paper/${paper.id}`}>{paper.title}</Link>
      </h3>
      {note && <p className="saved-note">{note}</p>}
      <div className="saved-actions">
        <details className="saved-edit">
          <summary aria-label={`${note ? "Edit note" : "Add a note"} for ${paper.title}`}>
            <span className="when-closed">{note ? "Edit note" : "Add a note"}</span>
            <span className="when-open">Close</span>
          </summary>
          <form action={updateSaved} className="stack">
            <input type="hidden" name="paper" value={paper.id} />
            <label htmlFor={noteId}>Note</label>
            <textarea id={noteId} name="note" defaultValue={note} maxLength={MAX_NOTE_LENGTH} rows={4} />
            <label htmlFor={statusId}>Group</label>
            <select id={statusId} name="status" defaultValue={status}>
              {SAVED_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS[s].label}
                </option>
              ))}
            </select>
            <button type="submit" className="button-primary">
              Keep note
            </button>
          </form>
        </details>
        <form action={updateSaved}>
          <input type="hidden" name="paper" value={paper.id} />
          <input type="hidden" name="note" value={note} />
          <input type="hidden" name="status" value={move.to} />
          <button type="submit" aria-label={`${move.label}: ${paper.title}`}>
            {move.label}
          </button>
        </form>
        <form action={react}>
          <input type="hidden" name="paper" value={paper.id} />
          <input type="hidden" name="kind" value="save" />
          <button type="submit" className="quiet" aria-label={`Remove ${paper.title} from saved`}>
            Remove
          </button>
        </form>
      </div>
    </li>
  );
}
