"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { hasUnsavedWork, isEditing, shouldRefresh } from "./refresh-on-focus";

/**
 * Fetches the page's data again, without a full reload, when the tab comes back (another app, another
 * device): a save or note made elsewhere then shows here (#94). Mounted once, in the layout.
 */
export function RefreshOnFocus() {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!shouldRefresh({ now, last, editing: isEditing(document.activeElement), unsaved: hasUnsavedWork() })) return;
      last = now;
      router.refresh();
    };
    // a tab shown again, or a window focused again while it stayed visible (a laptop beside the iPad)
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, [router]);
  return null;
}
