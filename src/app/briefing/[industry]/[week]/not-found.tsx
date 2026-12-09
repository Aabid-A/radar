import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <div className="notice">
        <h2>No such briefing</h2>
        <p>
          Briefings are named by industry and the Monday of their week. <Link href="/">Back to the latest briefings</Link>.
        </p>
      </div>
    </main>
  );
}
