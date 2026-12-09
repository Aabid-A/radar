export default function Loading() {
  return (
    <main aria-busy="true">
      <p className="label">Loading the briefing</p>
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton" />
    </main>
  );
}
