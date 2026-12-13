import { useEffect } from "react";

/**
 * Once the reader is open in the browser, asks Radar to start the paper's breakdown (ADR 0014): a POST, so it happens
 * only when a person opens the paper, never while a link prefetches the page. Radar makes one if there is none and the
 * answer says how it stands; nothing here waits for it or shows it.
 */
export function useStartBreakdown(url: string): void {
  useEffect(() => {
    fetch(url, { method: "POST" }).catch(() => {
      // offline or Radar unreachable: the next open asks again
    });
  }, [url]);
}
