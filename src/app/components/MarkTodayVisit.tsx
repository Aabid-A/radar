"use client";

import { useEffect } from "react";
import { markToday } from "@/app/today-visit";

/**
 * Records the Today visit after the page has rendered, so the page shows what was new before this view.
 * A server action does the write because only an action can set the browser's id cookie on a first visit.
 */
export function MarkTodayVisit() {
  useEffect(() => {
    void markToday();
  }, []);
  return null;
}
