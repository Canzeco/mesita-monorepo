"use client";

// Analytics' tab strip (MESITA-6731, Pato 2026-12-11: the menu is "Inbox,
// Analytics, Profile, Premier, Payments, General and Admin"). The old Monitor
// pages keep their own addresses; one menu row, Analytics, lights on all of
// them, and this strip under the header moves between them. Bids only with
// its flag (MESITA-6544), as before.

import Link from "next/link";
import { usePlaceTab, usePlaceTabFlags } from "@/lib/place-tab";
import { placeTabHref, type PlaceTab } from "@/lib/routes";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { PLACE_TAB_META } from "./place-tab-meta";

const STRIP: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "bids", "gifts", "payouts"];

export function AnalyticsTabs({ placeId }: { placeId: string }) {
  const tab = usePlaceTab();
  const flags = usePlaceTabFlags();
  const tabs = STRIP.filter((k) => k !== "bids" || flags.bids);
  return (
    <nav aria-label="Analytics" className="-mx-1 -mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {tabs.map((k) => {
        const on = k === tab;
        return (
          <Link
            key={k}
            href={placeTabHref(placeId, k)}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition-colors",
              on ? "bg-foreground text-paper" : "bg-card border-border text-foreground hover:bg-muted border",
              FOCUS_RING_CLASS,
            )}
          >
            {PLACE_TAB_META[k].label}
          </Link>
        );
      })}
    </nav>
  );
}
