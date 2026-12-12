"use client";

import { useEffect } from "react";
import { markToday } from "@/app/today-visit";

/**
 * Records the Today visit after the page has rendered, so the page shows what was new before this view.
 * A server action does the write because only an action can set the browser's id cookie on a first visit.
 * The action logs its own failures on the server; a failed call (say the server went away) is logged here.
 * Either way the page stays as it is.
 */
export function MarkTodayVisit() {
  useEffect(() => {
    markToday().catch((err: unknown) => console.error("Today visit not recorded:", err));
  }, []);
  return null;
}
