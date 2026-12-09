import Link from "next/link";
import { joinWaitlistAction } from "./actions";
import { errorMessage } from "@/app/messages";

export const metadata = { title: "Join the Radar waitlist" };

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ joined?: string; error?: string }> }) {
  const { joined, error } = await searchParams;
  const message = errorMessage(error);
  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / Waitlist
      </p>
      <h1>Join the waitlist</h1>
      <p className="lede">Radar is a weekly research briefing for builders. It opens to early readers soon.</p>
      {joined ? (
        <p role="status">You are on the list. When Radar opens we send one email with a sign-in link. Until then we send nothing else.</p>
      ) : (
        <>
          {message && <p role="alert">{message}</p>}
          <form action={joinWaitlistAction} className="stack">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required autoComplete="email" />
            <button type="submit">Join the waitlist</button>
          </form>
          <p className="muted">We use your address only to tell you when Radar opens.</p>
        </>
      )}
    </main>
  );
}
