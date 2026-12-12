import Link from "next/link";

export default function NotFound() {
  return (
    <main className="paper">
      <p className="label">Paper</p>
      <h1>We don&apos;t have that paper</h1>
      <p className="lede">
        It may not be judged yet. Papers are fetched and judged daily. <Link href="/">Back to the list</Link>
      </p>
    </main>
  );
}
