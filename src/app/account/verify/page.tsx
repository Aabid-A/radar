import Link from "next/link";
import { verifyLink } from "../actions";

export const dynamic = "force-dynamic";

// A button, not an automatic sign-in: mail scanners open links, and a link works only once.
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / Sign in
      </p>
      <h1>Finish signing in</h1>
      {token ? (
        <form action={verifyLink} className="stack">
          <input type="hidden" name="token" value={token} />
          <button type="submit">Sign in to Radar</button>
        </form>
      ) : (
        <p>
          This link is incomplete. <Link href="/account">Ask for a new one.</Link>
        </p>
      )}
    </main>
  );
}
