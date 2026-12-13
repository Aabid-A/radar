"use client";

import { usePathname } from "next/navigation";

/**
 * The search box in the header. The hosted site submits to the search page; a laptop Radar searches on Explore,
 * over all time, as search covers every paper. On Explore itself it is left out: the page has its own box, and
 * two would compete.
 */
export function HeaderSearch({ placeholder, explore = false }: { placeholder: string; explore?: boolean }) {
  const path = usePathname() ?? "";
  if (explore && path === "/explore") return null;
  return (
    <form className="site-search" action={explore ? "/explore" : "/search"} role="search">
      {explore && <input type="hidden" name="since" value="any" />}
      <label htmlFor="site-search-q" className="visually-hidden">
        Search papers
      </label>
      <input id="site-search-q" type="search" name="q" placeholder={placeholder} />
    </form>
  );
}
