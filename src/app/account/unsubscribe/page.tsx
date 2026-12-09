import Link from "next/link";
import { authSecret, isValidUnsubscribe } from "@/auth/tokens";
import { unsubscribeReader } from "../actions";

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ reader?: string; sig?: string; done?: string }> }) {
  const { reader = "", sig = "", done } = await searchParams;
  const valid = isValidUnsubscribe(reader, sig, authSecret());
  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / Unsubscribe
      </p>
      {done ? (
        <>
          <h1>You are unsubscribed</h1>
          <p className="lede">No more Monday emails. You can turn them back on from your account.</p>
        </>
      ) : valid ? (
        <>
          <h1>Unsubscribe from the Monday email?</h1>
          <form action={unsubscribeReader} className="stack">
            <input type="hidden" name="reader" value={reader} />
            <input type="hidden" name="sig" value={sig} />
            <button type="submit">Unsubscribe</button>
          </form>
        </>
      ) : (
        <h1>This unsubscribe link is not valid</h1>
      )}
    </main>
  );
}
