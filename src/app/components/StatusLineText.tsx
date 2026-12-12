import type { StatusLine } from "@/app/updated";

/** The status line (ADR 0008), the same under Today's heading and in the footer; a failed or overdue update reads brighter. */
export function StatusLineText({ status }: { status: StatusLine }) {
  return (
    <p className="meta status-line" data-state={status.state}>
      {status.text}
    </p>
  );
}
