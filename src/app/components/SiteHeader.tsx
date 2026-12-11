import Link from "next/link";
import { INDUSTRIES, INDUSTRY_LABELS, type Industry } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { NavLink } from "./NavLink";

/** The bar on every page: the name, one tab per industry, and the reader's own pages (no Account on a laptop Radar). */
export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="wordmark">
          Radar
        </Link>
        <nav className="site-tabs" aria-label="Industries">
          {(Object.keys(INDUSTRIES) as Industry[]).map((i) => (
            <NavLink key={i} href={`/briefing/${i}`} match={`/briefing/${i}`}>
              {INDUSTRY_LABELS[i]}
            </NavLink>
          ))}
        </nav>
        <nav className="site-links" aria-label="Your Radar">
          <NavLink href="/learn" match="/learn">
            Learn
          </NavLink>
          <NavLink href="/feedback" match="/feedback">
            Saved
          </NavLink>
          {isPersonal() ? null : (
            <NavLink href="/account" match="/account">
              Account
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>
        Papers from arXiv, with citations from OpenAlex and code from GitHub. Scores and reasons are written by an AI judge: read the paper
        before you build on it.
      </p>
    </footer>
  );
}
