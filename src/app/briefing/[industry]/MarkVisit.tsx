"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { markVisit } from "./visit";

/**
 * Records a view after the page has rendered, so the page itself shows what was new before this view.
 * Runs again on every change of the address, because a filter change is a client navigation that keeps
 * this component mounted, and each view must count to keep the visit going.
 * A server action does the write because only an action can set the browser's id cookie on a first visit.
 */
export function MarkVisit({ industry }: { industry: string }) {
  const query = useSearchParams().toString();
  useEffect(() => {
    void markVisit(industry);
  }, [industry, query]);
  return null;
}
