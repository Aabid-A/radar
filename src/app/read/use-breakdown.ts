"use client";

import { useEffect, useState } from "react";
import { ASK_AGAIN_MS, asksAgain, breakdownState, type BreakdownState } from "./learn";

/**
 * The paper's breakdown for the Learn panel. Once the reader is open in the browser it POSTs to `url`, which starts the
 * breakdown if the paper has none (ADR 0014): an effect, so rendering, or a link prefetching the page, never starts one.
 * Then it asks again with a GET every few seconds while the breakdown is being made (or Radar can't be reached), only
 * while the tab is in sight. A hidden tab stops asking; coming back asks at once.
 */
export function useBreakdown(url: string): BreakdownState {
  const [state, setState] = useState<BreakdownState>({ status: "asking" });

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: BreakdownState = { status: "asking" };
    let asking = false;
    let started = false;

    const ask = async () => {
      if (asking || gone) return;
      asking = true;
      clearTimeout(timer);
      let next: BreakdownState;
      try {
        // the first ask starts the breakdown if there is none; asking again only reads how it stands
        const res = await fetch(url, started ? { cache: "no-store" } : { method: "POST", cache: "no-store" });
        started = true;
        next = breakdownState(res.ok, res.ok ? await res.json() : undefined);
      } catch {
        next = { status: "unreachable" };
      }
      asking = false;
      if (gone) return;
      last = next;
      setState(next);
      if (asksAgain(next) && document.visibilityState === "visible") timer = setTimeout(() => void ask(), ASK_AGAIN_MS);
    };

    const onVisible = () => {
      if (document.visibilityState !== "visible") return clearTimeout(timer);
      if (asksAgain(last)) void ask();
    };

    void ask();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [url]);

  return state;
}
