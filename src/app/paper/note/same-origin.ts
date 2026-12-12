/**
 * Whether a POST comes from a page on this site, checked the way Next checks server actions: the Origin's
 * host must equal the first X-Forwarded-Host (set by a reverse proxy such as `tailscale serve`), else Host.
 *
 * A request with no Origin is let through, as Next does for server actions: browsers send Origin on every
 * cross-site POST (sendBeacon included), so a missing one means a same-site request from an older browser or
 * a hand-made request, which carries no cookies the sender didn't already have. An Origin that isn't a URL
 * ("null" from a sandboxed frame or a privacy redirect) is refused.
 */
export function isSameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  if (origin === null) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host");
  return !!host && originHost === host;
}
