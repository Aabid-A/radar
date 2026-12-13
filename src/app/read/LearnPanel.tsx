"use client";

import { useState, type ReactNode } from "react";
import type { Breakdown, Place } from "@/learn/types";
import { stepAfter, type BreakdownState } from "./learn";

type Props = {
  state: BreakdownState;
  /** Scroll the PDF to a place and glow its passage. */
  onGo: (place: Place) => void;
  onClose: () => void;
  /** Whether the passage last gone to is lit on the PDF (found in its page's text). */
  glowing: boolean;
};

export const LEARN_PANEL_ID = "learn-panel";

/**
 * The Learn panel beside the PDF (below it on a portrait iPad): the paper's breakdown as plain cards, and a walk
 * through its method one step at a time. Each step and key term that points at a passage jumps the PDF there and
 * glows it. While the breakdown is being made, or if it can't be, the panel says so; the reader works the same.
 */
export function LearnPanel({ state, onGo, onClose, glowing }: Props) {
  return (
    <aside id={LEARN_PANEL_ID} className="learn-panel" aria-labelledby="learn-title">
      <div className="learn-head">
        <h2 id="learn-title">Learn this paper</h2>
        <button type="button" className="reader-tool learn-close" onClick={onClose} title="Close">
          <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
          <span className="visually-hidden">Close Learn</span>
        </button>
      </div>
      {state.status === "ready" ? <Ready breakdown={state.breakdown} onGo={onGo} glowing={glowing} /> : <Waiting state={state} />}
    </aside>
  );
}

/** What the panel says while there is no breakdown to show, in plain words. */
function waitingWords(state: Exclude<BreakdownState, { status: "ready" }>): { title: string; text: string } {
  switch (state.status) {
    case "asking":
      return { title: "Getting the breakdown", text: "One moment." };
    case "making":
      return {
        title: "Making the breakdown",
        text: "Radar is reading this paper to explain it in plain steps. It takes a minute or two and fills in here by itself. Keep reading meanwhile.",
      };
    case "failed":
      return { title: "Couldn't make the breakdown", text: state.why };
    case "none":
      return { title: "No breakdown yet", text: "Open the paper again to make one." };
    case "refused":
      return { title: "Radar won't share the breakdown", text: "Radar turned the request away. Reload the page to ask again." };
    case "error":
      return state.stopped
        ? { title: "Radar ran into a problem", text: "Radar answered with an error several times, so the panel stopped asking. Reload the page to try again." }
        : { title: "Radar ran into a problem", text: "Radar answered with an error. The panel will ask again in a moment." };
    case "unreachable":
      return state.stopped
        ? { title: "Can't reach Radar", text: "The laptop couldn't be reached after several tries, so the panel stopped asking. Reload the page once it's back." }
        : { title: "Can't reach Radar", text: "The laptop can't be reached right now. The panel will ask again in a moment." };
  }
}

function Waiting({ state }: { state: Exclude<BreakdownState, { status: "ready" }> }) {
  const { title, text } = waitingWords(state);
  const busy = state.status === "asking" || state.status === "making";
  return (
    <div className="learn-waiting" data-state={state.status} role="status" aria-busy={busy}>
      <p className="learn-waiting-title">{title}</p>
      <p>{text}</p>
      {state.status !== "asking" && state.status !== "making" && <p className="learn-waiting-more">Everything else in the reader works as usual.</p>}
      {busy && (
        <div className="learn-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
    </div>
  );
}

/** The breakdown as cards, or the walk through its steps while one is under way. */
function Ready({ breakdown, onGo, glowing }: { breakdown: Breakdown; onGo: (place: Place) => void; glowing: boolean }) {
  const [walk, setWalk] = useState<number | null>(null);
  // the step or term the PDF shows now, marked in the panel so the two read as one
  const [shown, setShown] = useState<string>();
  const go = (id: string, place: Place | null) => {
    setShown(id);
    if (place) onGo(place);
  };
  const walkTo = (at: number) => {
    setWalk(at);
    const step = breakdown.steps[at];
    if (step) go(`step-${at}`, step.place);
  };

  const walking = walk !== null && breakdown.steps[walk] ? walk : null;
  return (
    <>
      {/* one live region, mounted for as long as the breakdown shows, so each step of the walk is read out */}
      <p className="visually-hidden" aria-live="polite">
        {walking === null ? "" : walkAnnouncement(breakdown, walking)}
      </p>
      {walking === null ? (
        <Cards breakdown={breakdown} shown={shown} go={go} walkTo={walkTo} />
      ) : (
        <Walk
          breakdown={breakdown}
          at={walking}
          glowing={glowing}
          onMove={(move) => walkTo(stepAfter(walking, move, breakdown.steps.length))}
          onDone={() => setWalk(null)}
        />
      )}
    </>
  );
}

/** What a screen reader hears at each step of the walk. */
const walkAnnouncement = (breakdown: Breakdown, at: number): string => {
  const step = breakdown.steps[at]!;
  return `Step ${at + 1} of ${breakdown.steps.length}: ${step.title}. ${step.explanation}${step.place ? ` Page ${step.place.page}.` : ""}`;
};

function Cards({
  breakdown,
  shown,
  go,
  walkTo,
}: {
  breakdown: Breakdown;
  shown?: string;
  go: (id: string, place: Place | null) => void;
  walkTo: (at: number) => void;
}) {
  return (
    <div className="learn-cards">
      <Card title="The problem">
        <p>{breakdown.problem}</p>
      </Card>
      <Card title="The key idea">
        <p>{breakdown.keyIdea}</p>
      </Card>
      <Card title="How it works">
        <button type="button" className="button button-primary learn-walk-start" onClick={() => walkTo(0)}>
          Walk me through it
          <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <ol className="learn-steps">
          {breakdown.steps.map((s, i) => (
            <li key={i}>
              <Pointing id={`step-${i}`} shown={shown} place={s.place} onGo={go}>
                <span className="learn-step-number" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="learn-item-text">
                  <span className="learn-item-title">{s.title}</span>
                  <span>{s.explanation}</span>
                </span>
              </Pointing>
            </li>
          ))}
        </ol>
      </Card>
      <Card title="Results">
        <p>{breakdown.results}</p>
      </Card>
      <Card title="Why it matters">
        <p>{breakdown.whyItMatters}</p>
      </Card>
      <Card title="Key terms">
        <ul className="learn-terms">
          {breakdown.keyTerms.map((t, i) => (
            <li key={i}>
              <Pointing id={`term-${i}`} shown={shown} place={t.place} onGo={go}>
                <span className="learn-item-text">
                  <span className="learn-item-title">{t.term}</span>
                  <span>{t.explanation}</span>
                </span>
              </Pointing>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="learn-card">
      <h3 className="label">{title}</h3>
      {children}
    </section>
  );
}

/** Where a step or term comes from, said under it: its page, or that it points at no one passage. */
function PlaceNote({ place }: { place: Place | null }) {
  return place ? (
    <span className="learn-place">
      <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM9.5 12.5h6M9.5 16h4" />
      </svg>
      Page {place.page}
    </span>
  ) : (
    <span className="learn-place" data-none="">
      No passage marked
    </span>
  );
}

/** A step or term in the cards: a button that shows its passage on the PDF, or plain text when it points at none. */
function Pointing({
  id,
  shown,
  place,
  onGo,
  children,
}: {
  id: string;
  shown?: string;
  place: Place | null;
  onGo: (id: string, place: Place | null) => void;
  children: ReactNode;
}) {
  if (!place) {
    return (
      <div className="learn-item">
        {children}
        <PlaceNote place={null} />
      </div>
    );
  }
  return (
    <button type="button" className="learn-item" aria-current={shown === id || undefined} onClick={() => onGo(id, place)} title={`Show on page ${place.page}`}>
      {children}
      <PlaceNote place={place} />
    </button>
  );
}

/** One step of the method at a time, with Back and Next; each move shows the step's passage on the PDF. */
export function Walk({
  breakdown,
  at,
  glowing,
  onMove,
  onDone,
}: {
  breakdown: Breakdown;
  at: number;
  /** Whether this step's passage is lit on the PDF: only then does the walk say it's glowing. */
  glowing: boolean;
  onMove: (move: 1 | -1) => void;
  onDone: () => void;
}) {
  const step = breakdown.steps[at]!;
  const count = breakdown.steps.length;
  const last = at === count - 1;
  return (
    <div className="learn-walk">
      <div className="learn-walk-top">
        <button type="button" className="reader-tool learn-walk-exit" onClick={onDone}>
          <svg className="reader-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          <span>All cards</span>
        </button>
        <p className="label learn-walk-count">
          Step {at + 1} of {count}
        </p>
      </div>
      <ol className="learn-progress" aria-hidden="true">
        {breakdown.steps.map((_, i) => (
          <li key={i} data-state={i < at ? "done" : i === at ? "now" : undefined} />
        ))}
      </ol>
      <section className="learn-card learn-walk-step" key={at}>
        <h3>{step.title}</h3>
        <p>{step.explanation}</p>
        {step.place ? (
          <p className="learn-walk-place">
            <PlaceNote place={step.place} />
            {glowing && <span className="learn-walk-hint">glowing on the PDF</span>}
          </p>
        ) : (
          <p className="learn-walk-place">
            <PlaceNote place={null} />
            <span className="learn-walk-hint">its words weren’t found on the page</span>
          </p>
        )}
      </section>
      <div className="learn-walk-moves">
        <button type="button" className="button learn-back" onClick={() => onMove(-1)} disabled={at === 0}>
          Back
        </button>
        {last ? (
          <button type="button" className="button button-primary learn-next" onClick={onDone}>
            Done
          </button>
        ) : (
          <button type="button" className="button button-primary learn-next" onClick={() => onMove(1)}>
            Next step
          </button>
        )}
      </div>
    </div>
  );
}
