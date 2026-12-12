import { NextResponse, type NextRequest } from "next/server";
import { isPersonal } from "@/config/mode";
import { oldPageTarget } from "@/app/old-pages";

/**
 * On a laptop Radar, sends bookmarks to the old industry pages, search and Learn to Explore and the paper page
 * (rules in src/app/old-pages.ts). The hosted site keeps those pages, so the mode is read on every request.
 * 307, not 308: the target depends on the mode and on today's date, so browsers must not cache it.
 */
export function proxy(request: NextRequest) {
  if (!isPersonal() || (request.method !== "GET" && request.method !== "HEAD")) return NextResponse.next();
  const target = oldPageTarget(request.nextUrl.pathname, request.nextUrl.searchParams);
  return target ? NextResponse.redirect(new URL(target, request.url), 307) : NextResponse.next();
}

export const config = { matcher: ["/briefing/:path*", "/search", "/learn", "/learn/:path*"] };
