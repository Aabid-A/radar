"use client";

import { useEffect, useState } from "react";
import { breakdownState, nextAsk, type BreakdownState } from "./learn";

/**
 * The paper's breakdown for the Learn panel. Once the reader is open in the browser it POSTs to `url`, which starts the
 * breakdown if the paper has none (ADR 0014): an effect, so rendering, or a link prefetching the page, never starts one.
 * Then it asks again with a GET every few seconds while the breakdown is being made. After an error, or Radar out of
 * reach, it waits longer each time and stops after a few tries (nextAsk); a refusal isn't asked again. Only while the
 * tab is in sight: a hidden tab stops asking, and coming back asks at once unless it had stopped.
 */
export function useBreakdown(url: string): BreakdownState {
  const [state, setState] = useState<BreakdownState>({ status: "asking" });

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait: number | undefined;
    let problems = 0;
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
        next = breakdownState(res.status, res.ok ? await res.json().catch(() => undefined) : undefined);
      } catch {
        next = { status: "unreachable" };
      }
      asking = false;
      if (gone) return;
      problems = next.status === "error" || next.status === "unreachable" ? problems + 1 : 0;
      wait = nextAsk(next, problems);
      if (wait === undefined && (next.status === "error" || next.status === "unreachable")) next = { ...next, stopped: true };
      setState(next);
      if (wait !== undefined && document.visibilityState === "visible") timer = setTimeout(() => void ask(), wait);
    };

    const onVisible = () => {
      if (document.visibilityState !== "visible") return clearTimeout(timer);
      if (wait !== undefined) void ask();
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
