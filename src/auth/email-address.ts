/** Thrown when an address is not usable. Callers show a fixed message, never this text. */
export class InvalidEmailError extends Error {
  constructor() {
    super("invalid email address");
  }
}

// ASCII only, one @, dot-separated domain labels and a letter TLD: rejects look-alike
// Unicode, markup and trailing dots that would otherwise be stored as separate addresses.
const EMAIL = /^[a-z0-9._%+-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** The one stored form of an address: NFKC, invisible characters removed, trimmed, lower case. */
export function normalizeEmail(raw: string): string {
  const email = raw.normalize("NFKC").replace(INVISIBLE, "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) throw new InvalidEmailError();
  return email;
}
