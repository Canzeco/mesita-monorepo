"use client";

// Opening a place from a tap (MESITA-2816): lib/navigate.ts bound to the
// router. Every place open (a Mesita card, a Google-only card's opening
// screen, Ask AI's answer) calls this, never a bare router.push.

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { navigateTo, type Motion } from "@/lib/navigate";

/** `motion: "drill"` slides a pushed page in from the right (MESITA-3644);
 *  a place panel slides itself, so a place open passes none. */
export function useOpenPlaceHref(): (href: string, opts?: { motion?: Motion | "drill" }) => void {
  const router = useRouter();
  return useCallback(
    (href: string, opts?: { motion?: Motion | "drill" }) => navigateTo(router, href, opts),
    [router],
  );
}
