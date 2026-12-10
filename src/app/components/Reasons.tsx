"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CHANGE_EVENT } from "./display-options";

/** The "Why?" disclosure; follows the "expand reasons by default" option. */
export function Reasons({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Only follow the option when it changes, so other changes keep items the reader opened.
    let last: string | undefined;
    const sync = () => {
      const now = document.documentElement.dataset.reasons;
      if (ref.current && now !== last) ref.current.open = now === "open";
      last = now;
    };
    sync();
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);
  return (
    <details className="why" ref={ref}>
      <summary>Why?</summary>
      {children}
    </details>
  );
}
