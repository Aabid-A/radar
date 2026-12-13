import Link from "next/link";
import { INDUSTRIES, INDUSTRY_LABELS, type Industry } from "@/config/industries";
import { isPersonal } from "@/config/mode";
import { statusLine } from "@/app/updated";
import { StatusLineText } from "./StatusLineText";
import { HeaderSearch } from "./HeaderSearch";
import { NavLink } from "./NavLink";

/** A laptop Radar's bar (ADR 0007): the name, its three places, and search. No Learn or Search links: both live on Explore and the paper page now. */
function PersonalHeader() {
  return (
    <header className="site-header site-header-personal">
      <div className="site-header-inner">
        <Link href="/" className="wordmark">
          Radar
        </Link>
        <nav className="site-places" aria-label="Main">
          <NavLink href="/" match="/">
            Today
          </NavLink>
          <NavLink href="/explore" match="/explore">
            Explore
          </NavLink>
          <NavLink href="/feedback" match="/feedback">
            Saved
          </NavLink>
        </nav>
        <HeaderSearch placeholder="Search papers" explore />
      </div>
    </header>
  );
}

/** The bar on every page: Today, Explore, Saved and search on a laptop Radar; on the hosted site the name, one tab per industry, search, and the reader's own pages. */
export function SiteHeader() {
  if (isPersonal()) return <PersonalHeader />;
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
        <HeaderSearch placeholder="Search" />
        <nav className="site-links" aria-label="Your Radar">
          <NavLink href="/search" match="/search" className="search-link">
            Search
          </NavLink>
          <NavLink href="/learn" match="/learn">
            Learn
          </NavLink>
          <NavLink href="/feedback" match="/feedback">
            Saved
          </NavLink>
          <NavLink href="/account" match="/account">
            Account
          </NavLink>
        </nav>
      </div>
    </header>
  );
}

/** The data sources, and on a laptop Radar the status line: when Radar last updated, or that an update failed or is overdue. */
export async function SiteFooter() {
  const status = isPersonal() ? await statusLine() : undefined;
  return (
    <footer className={isPersonal() ? "site-footer site-footer-personal" : "site-footer"}>
      {status && <StatusLineText status={status} />}
      <p>
        Papers from arXiv, with citations from OpenAlex and code from GitHub. Scores and reasons are written by an AI judge: read the paper
        before you build on it.
      </p>
    </footer>
  );
}
