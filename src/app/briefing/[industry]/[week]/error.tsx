"use client";

export default function BriefingError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <div className="notice" role="alert">
        <h2>The briefing could not be loaded</h2>
        <p>Something went wrong reading it. Try again in a moment.</p>
        <button type="button" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
