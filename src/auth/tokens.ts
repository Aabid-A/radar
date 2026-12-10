import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** AUTH_SECRET signs and hashes every token. Read at call time; never logged. */
export function authSecret(env: Record<string, string | undefined> = process.env): string {
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET must be set to at least 16 characters");
  return secret;
}

/** True when AUTH_SECRET is usable. Otherwise logs the variable's name (never a value) so the operator can fix it. */
export function authConfigured(env: Record<string, string | undefined> = process.env, log: (m: string) => void = console.error): boolean {
  const ok = (env.AUTH_SECRET?.length ?? 0) >= 16;
  if (!ok) log("AUTH_SECRET is missing or shorter than 16 characters: sign-in is unavailable");
  return ok;
}

/** A new random token for a link or cookie. */
export const newToken = (): string => randomBytes(32).toString("base64url");

/** What the database stores for a token. */
export const hashToken = (token: string, secret: string): string => createHmac("sha256", secret).update(`token:${token}`).digest("hex");

/** A signature that proves an unsubscribe link was made by us for this reader. */
export const unsubscribeSignature = (readerId: string, secret: string): string =>
  createHmac("sha256", secret).update(`unsubscribe:${readerId}`).digest("base64url");

export function isValidUnsubscribe(readerId: string, signature: string, secret: string): boolean {
  const a = Buffer.from(unsubscribeSignature(readerId, secret));
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
