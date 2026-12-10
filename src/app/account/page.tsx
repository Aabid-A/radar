import Link from "next/link";
import { INDUSTRIES, INDUSTRY_LABELS, type Industry } from "@/config/industries";
import { openStoreFromEnv } from "@/store";
import { saveIndustries, sendLink, signOut } from "./actions";
import { currentReader } from "./session";
import { authConfigured } from "@/auth/tokens";
import { listNames, retiredChoices } from "@/auth/industries";
import { errorMessage } from "@/app/messages";

export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string; saved?: string }> }) {
  const { sent, error, saved } = await searchParams;
  const message = errorMessage(error);
  if (!authConfigured()) {
    return (
      <main>
        <p className="label">
          <Link href="/">Radar</Link> / Account
        </p>
        <h1>Sign-in is unavailable</h1>
        <p className="lede">Sign-in is not set up on this site right now. Please try again later.</p>
      </main>
    );
  }
  const store = openStoreFromEnv();
  let reader;
  try {
    await store.migrate();
    reader = await currentReader(store);
  } finally {
    await store.close();
  }

  const retired = reader ? retiredChoices(reader.industries) : [];

  return (
    <main>
      <p className="label">
        <Link href="/">Radar</Link> / Account
      </p>
      {reader ? (
        <>
          <h1>Your industries</h1>
          <p className="lede">
            Signed in as {reader.email}. Pick the industries you want in your Monday email.
          </p>
          {saved && <p role="status">Saved.</p>}
          {retired.length > 0 && (
            <p role="status">
              Radar no longer covers {listNames(retired)}. You can pick other industries below.
            </p>
          )}
          {reader.unsubscribed && <p role="status">You are unsubscribed. Saving industries turns the email back on.</p>}
          <form action={saveIndustries} className="stack">
            <fieldset>
              <legend className="muted">Industries</legend>
              {(Object.keys(INDUSTRIES) as Industry[]).map((i) => (
                <label key={i} className="choice">
                  <input type="checkbox" name="industry" value={i} defaultChecked={reader.industries.includes(i)} /> {INDUSTRY_LABELS[i]}
                </label>
              ))}
            </fieldset>
            <button type="submit">Save</button>
          </form>
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </>
      ) : (
        <>
          <h1>Sign in</h1>
          <p className="lede">Enter your email and we send you a link. No password to remember.</p>
          {message && <p role="alert">{message}</p>}
          {sent ? (
            <p role="status">Check your inbox for the sign-in link. It works once and expires in 15 minutes.</p>
          ) : (
            <form action={sendLink} className="stack">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
              <button type="submit">Send me a link</button>
            </form>
          )}
        </>
      )}
    </main>
  );
}
