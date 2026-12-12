import { notForMe, save, undoNotForMe } from "@/app/feedback/actions";

/** Save: saved (exploring) plus a thumbs-up. Shows "Saved" once pressed. */
export function SaveForm({ paperId, saved, className }: { paperId: string; saved: boolean; className?: string }) {
  return (
    <form action={save}>
      <input type="hidden" name="paper" value={paperId} />
      <button type="submit" className={className} aria-pressed={saved}>
        {saved ? "Saved" : "Save"}
      </button>
    </form>
  );
}

/** Not for me: a thumbs-down, and the paper leaves the reader's lists. */
export function NotForMeForm({ paperId, className }: { paperId: string; className?: string }) {
  return (
    <form action={notForMe}>
      <input type="hidden" name="paper" value={paperId} />
      <button type="submit" className={className}>
        Not for me
      </button>
    </form>
  );
}

/** What a hidden paper shows in place of its actions: a line saying so, and Undo. */
export function HiddenNotice({ paperId, className }: { paperId: string; className?: string }) {
  return (
    <form action={undoNotForMe} className={className}>
      <input type="hidden" name="paper" value={paperId} />
      <span className="muted">Hidden from your lists. </span>
      <button type="submit">Undo</button>
    </form>
  );
}
