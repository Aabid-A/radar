import { AUTH_CONFIG } from "@/config/industries";
import type { EmailSender } from "@/email/send";
import type { Reader, Store } from "@/store/types";
import { hashToken, newToken } from "./tokens";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string): boolean => s.length <= 254 && EMAIL.test(s);

type Deps = { store: Store; secret: string; now?: () => Date };

/** Email a one-time sign-in link. Same outcome whether or not the address is known. */
export async function requestLogin(deps: Deps & { send: EmailSender; baseUrl: string }, email: string): Promise<void> {
  if (!isEmail(email)) throw new Error("Enter a valid email address");
  const now = deps.now?.() ?? new Date();
  const token = newToken();
  await deps.store.saveLoginToken(hashToken(token, deps.secret), email, new Date(now.getTime() + AUTH_CONFIG.loginLinkTtlMs));
  const link = `${deps.baseUrl}/account/verify?token=${token}`;
  await deps.send({
    to: email.trim().toLowerCase(),
    subject: "Your Radar sign-in link",
    text: `Sign in to Radar: ${link}\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
    html: `<p><a href="${link}">Sign in to Radar</a></p><p>The link works once and expires in 15 minutes. If you did not ask for it, ignore this email.</p>`,
  });
}

/**
 * Turn a magic link into a session. Creates the reader on first use and moves
 * anonymous feedback to them. Returns the session token for the cookie.
 */
export async function completeLogin(
  deps: Deps,
  token: string,
  anonId?: string,
): Promise<{ sessionToken: string; reader: Reader } | undefined> {
  const email = await deps.store.consumeLoginToken(hashToken(token, deps.secret));
  if (!email) return undefined;
  const now = deps.now?.() ?? new Date();
  const reader = await deps.store.upsertReader(email);
  if (anonId) await deps.store.claimAnonymousFeedback(anonId, reader.id);
  const sessionToken = newToken();
  await deps.store.saveSession(hashToken(sessionToken, deps.secret), reader.id, new Date(now.getTime() + AUTH_CONFIG.sessionTtlMs));
  return { sessionToken, reader };
}

export const readerForSession = (deps: Deps, sessionToken: string): Promise<Reader | undefined> =>
  deps.store.getSessionReader(hashToken(sessionToken, deps.secret));

export const endSession = (deps: Deps, sessionToken: string): Promise<void> => deps.store.deleteSession(hashToken(sessionToken, deps.secret));
