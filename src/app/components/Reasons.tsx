"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CHANGE_EVENT } from "./DisplaySettings";

/** The "Why?" disclosure; follows the "expand reasons by default" option. */
export function Reasons({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const sync = () => {
      if (ref.current) ref.current.open = document.documentElement.dataset.reasons === "open";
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
