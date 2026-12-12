import Link from "next/link";
import { paperPath } from "@/app/paper/path";
import { INDUSTRY_LABELS } from "@/config/industries";
import { industriesOf } from "@/rank/search";
import { openStoreFromEnv } from "@/store";
import { SAVED_STATUSES, type Saved, type SavedStatus } from "@/store/types";
import { react, updateSaved } from "./actions";
import { NoteEditor } from "./NoteEditor";
import { feedbackOwner } from "./owner";

export const dynamic = "force-dynamic";

/** Each saved status's name, what it means, how a paper gets there, and the button that moves a paper out of it. */
const STATUS: Record<SavedStatus, { label: string; hint: string; empty: string; move: { to: SavedStatus; label: string } }> = {
  building: {
    label: "Building",
    hint: "Ideas you are working on.",
    empty: "Nothing here yet. Press Start building on a paper you are exploring.",
    move: { to: "exploring", label: "Move to Exploring" },
  },
  exploring: {
    label: "Exploring",
    hint: "Saved to look into.",
    empty: "Nothing here yet. Press Save on any paper to keep it here.",
    move: { to: "building", label: "Start building" },
  },
  dropped: {
    label: "Dropped",
    hint: "Kept for reference. These no longer count toward your taste.",
    empty: "",
    move: { to: "exploring", label: "Move to Exploring" },
  },
};

/** The choices in the note form's Status select. */
const STATUS_OPTIONS = SAVED_STATUSES.map((value) => ({ value, label: STATUS[value].label }));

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
          const { label, hint, empty } = STATUS[status];
          const group = saved.filter((s) => s.status === status);
          return (
            <section key={status} className="saved-group" aria-labelledby={`saved-${status}`}>
              <h2 id={`saved-${status}`}>
                {label} <span className="count">{group.length}</span>
              </h2>
              <p className="meta">{hint}</p>
              {group.length === 0 ? (
                <p className="saved-empty">{empty}</p>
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
  const industries = industriesOf(paper.categories);
  const move = STATUS[status].move;
  return (
    <li className="saved-entry">
      {industries.length > 0 && <p className="label">{industries.map((i) => INDUSTRY_LABELS[i]).join(" · ")}</p>}
      <h3 className="saved-title">
        <Link href={paperPath(paper.id)}>{paper.title}</Link>
      </h3>
      {note && <p className="saved-note">{note}</p>}
      <NoteEditor paperId={paper.id} title={paper.title} note={note} status={status} statuses={STATUS_OPTIONS}>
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
      </NoteEditor>
    </li>
  );
}
