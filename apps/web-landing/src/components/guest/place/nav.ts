"use client";

import type { useRouter } from "next/navigation";

type Router = ReturnType<typeof useRouter>;

/** Back where the visitor came from, or `fallback` (Home) on a cold open: a
 *  shared link opened in a new tab has no page of ours to go back to. */
export function goBack(router: Router, fallback = "/discover"): void {
  if (typeof window !== "undefined" && window.history.length > 1) {
    router.back();
    return;
  }
  router.push(fallback);
}
