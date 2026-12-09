import { domainToASCII, domainToUnicode } from "node:url";

/** Thrown when an address is not usable. Callers show a fixed message, never this text. */
export class InvalidEmailError extends Error {
  constructor() {
    super("invalid email address");
  }
}

// Local part: the ASCII characters RFC 5322 allows unquoted. Domain: checked in its punycode
// form (ASCII labels, a letter or punycode TLD) and stored as typed, so readers saved before this
// check keep matching their account in whichever form they used. The typed domain must already be
// its own punycode or Unicode form: that rejects characters IDNA silently drops (soft hyphens,
// joiners, variation selectors), which would otherwise store look-alike copies. Rejects markup, look-alike Unicode
// in the local part and trailing dots, which would otherwise be stored as separate addresses.
const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** The one stored form of an address: NFKC, invisible characters removed, trimmed, lower case. */
export function normalizeEmail(raw: string): string {
  const cleaned = raw.normalize("NFKC").replace(INVISIBLE, "").trim().toLowerCase();
  const at = cleaned.lastIndexOf("@");
  const local = cleaned.slice(0, at);
  const domain = cleaned.slice(at + 1);
  const ascii = at > 0 ? domainToASCII(domain) : "";
  const canonical = domain === ascii || domain === domainToUnicode(ascii);
  if (at <= 0 || local.length > 64 || cleaned.length > 254 || !LOCAL.test(local) || !DOMAIN.test(ascii) || !canonical) {
    throw new InvalidEmailError();
  }
  return cleaned;
}
