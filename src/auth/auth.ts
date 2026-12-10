import { AUTH_CONFIG } from "@/config/industries";
import type { EmailSender } from "@/email/send";
import type { Reader, Store } from "@/store/types";
import { timingSafeEqual } from "node:crypto";
import { normalizeEmail } from "./email-address";
import { underCap } from "@/store/rate-cap";
import { hashToken, newToken } from "./tokens";

const safeEqual = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type Deps = { store: Store; secret: string; now?: () => Date };

/** Proof that this browser asked for the link: kept in a cookie, checked when the link is used. */
export const loginBinding = (token: string, secret: string): string => hashToken(`bind:${token}`, secret);

/**
 * Email a one-time sign-in link. Same outcome whether or not the address is known.
 * Returns the browser binding for the link, or undefined when nothing was sent because
 * the address has already had `maxLinksPerEmail` links in this link-lifetime window (stops inbox flooding).
 */
export async function requestLogin(deps: Deps & { send: EmailSender; baseUrl: string }, rawEmail: string, client?: string): Promise<string | undefined> {
  const email = normalizeEmail(rawEmail);
  const now = deps.now?.() ?? new Date();
  // A client past its own limit is turned away before it can use up any address's cap.
  if (client && !(await underCap(deps.store, `login-client:${client}`, AUTH_CONFIG.maxRequestsPerClient, AUTH_CONFIG.loginLinkTtlMs, now))) return undefined;
  if (!(await underCap(deps.store, `login:${email}`, AUTH_CONFIG.maxLinksPerEmail, AUTH_CONFIG.loginLinkTtlMs, now))) return undefined;
  const token = newToken();
  await deps.store.saveLoginToken(hashToken(token, deps.secret), email, new Date(now.getTime() + AUTH_CONFIG.loginLinkTtlMs));
  const link = `${deps.baseUrl}/account/verify?token=${token}`;
  await deps.send({
    to: email,
    subject: "Your Radar sign-in link",
    text: `Sign in to Radar: ${link}\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
    html: `<p><a href="${link}">Sign in to Radar</a></p><p>The link works once and expires in 15 minutes. If you did not ask for it, ignore this email.</p>`,
  });
  return loginBinding(token, deps.secret);
}

/**
 * Turn a magic link into a session. Creates the reader on first use. Moves anonymous
 * feedback to them only when `binding` shows this browser asked for the link: otherwise
 * someone could get a victim to open the attacker's link and take the victim's feedback.
 * Returns the session token for the cookie.
 */
export async function completeLogin(
  deps: Deps,
  token: string,
  anonId?: string,
  binding?: string,
): Promise<{ sessionToken: string; reader: Reader } | undefined> {
  const email = await deps.store.consumeLoginToken(hashToken(token, deps.secret));
  if (!email) return undefined;
  const now = deps.now?.() ?? new Date();
  const reader = await deps.store.upsertReader(email);
  if (anonId && binding !== undefined && safeEqual(binding, loginBinding(token, deps.secret))) await deps.store.claimAnonymousFeedback(anonId, reader.id);
  await deps.store.deleteReaderSessions(reader.id); // a new sign-in ends the reader's older sessions
  const sessionToken = newToken();
  await deps.store.saveSession(hashToken(sessionToken, deps.secret), reader.id, new Date(now.getTime() + AUTH_CONFIG.sessionTtlMs));
  return { sessionToken, reader };
}

export const readerForSession = (deps: Deps, sessionToken: string): Promise<Reader | undefined> =>
  deps.store.getSessionReader(hashToken(sessionToken, deps.secret));

export const endSession = (deps: Deps, sessionToken: string): Promise<void> => deps.store.deleteSession(hashToken(sessionToken, deps.secret));
