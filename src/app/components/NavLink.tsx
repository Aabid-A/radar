"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** A header link marked as the current page when the path is under `match`. */
export function NavLink({ href, match, className, children }: { href: string; match: string; className?: string; children: ReactNode }) {
  const path = usePathname() ?? "";
  const here = path === match || path.startsWith(`${match}/`);
  return (
    <Link href={href} className={className} aria-current={here ? "page" : undefined}>
      {children}
    </Link>
  );
}
