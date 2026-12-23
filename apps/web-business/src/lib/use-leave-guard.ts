"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { placeIdFromPathname } from "@/lib/routes";
import { guardUnsavedEdits, othersUnsaved } from "@/lib/unsaved-edits";

const MARK = "__mesitaLeaveGuard";

/**
 * Asks before a page whose draft lives in the page itself is left with unsaved
 * changes (MESITA-7708). Unlike the profile's guard (PlaceContext), whose form
 * stays mounted under every tab of the place, ANY other page drops the draft,
 * so every in-app link asks, and so does Back. Closing the tab asks through
 * `beforeunload`.
 *
 * While dirty, one extra history entry of the same address sits on top: Back
 * steps off it without leaving, it is put back, and the page asks.
 */
export function useLeaveGuard(key: string, dirty: boolean) {
  const router = useRouter();
  /** What waits for an answer: an address, or a step back. */
  const [asking, setAsking] = useState<{ to: string; link: HTMLAnchorElement } | { to: null } | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    const free = guardUnsavedEdits(key);
    const here = window.location.href;
    const mark = () => window.history.pushState({ [MARK]: key }, "", here);
    mark();

    const onPop = () => {
      if (leaving.current) return;
      mark();
      setAsking({ to: null });
    };
    const onClick = (e: MouseEvent) => {
      if (leaving.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
      const url = new URL(a.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setAsking({ to: `${url.pathname}${url.search}${url.hash}`, link: a });
    };
    window.addEventListener("popstate", onPop);
    // On the window, so it runs before the profile's guard (on the document):
    // this draft is asked about first, then the profile's (leave, below).
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("click", onClick, true);
      free();
      // Saved while the question was open: nothing is left to ask about.
      setAsking(null);
      // Saved or discarded in place: step back off the extra entry, but only
      // while it is still the one we are on.
      const state = window.history.state as Record<string, unknown> | null;
      if (!leaving.current && state?.[MARK] === key && window.location.href === here) window.history.back();
    };
  }, [key, dirty]);

  return {
    asking: asking !== null,
    stay: () => setAsking(null),
    leave: () => {
      leaving.current = true;
      setAsking(null);
      if (asking?.to) {
        const place = placeIdFromPathname(window.location.pathname);
        if (othersUnsaved(key) && placeIdFromPathname(asking.to.split(/[?#]/)[0]) !== place && asking.link.isConnected) {
          // The profile's draft is dropped too by leaving the place: press the link again past this
          // guard, so its own question comes next.
          asking.link.click();
          leaving.current = false;
          return;
        }
        // A link replaces the extra entry.
        router.replace(asking.to);
        return;
      }
      // Back steps over the extra entry and this page. The page is the tab's
      // first one when only those two exist: home is what is left.
      if (window.history.length > 2) window.history.go(-2);
      else router.replace("/");
    },
  };
}
