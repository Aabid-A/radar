"use client";

import { useEffect } from "react";
import { markVisit } from "./visit";

/**
 * Records the view after the page has rendered, so the page itself shows what was new before this view.
 * A server action does the write because only an action can set the browser's id cookie on a first visit.
 */
export function MarkVisit({ industry }: { industry: string }) {
  useEffect(() => {
    void markVisit(industry);
  }, [industry]);
  return null;
}
