"use client";

// Analytics' tab strip (MESITA-6731, Pato 2026-12-11: the menu is "Inbox,
// Analytics, Profile, Premier, Payments, General and Admin"). The old Monitor
// pages keep their own addresses; one menu row, Analytics, lights on all of
// them, and this strip under the header moves between them. Bids only with
// its flag (MESITA-6544), as before. Until payments are on, the money tabs
// wear a lock (MESITA-6729) and open the "Set up payments" panel.

import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { usePlaceTab, usePlaceTabFlags } from "@/lib/place-tab";
import { PAYMENTS_LOCKED_TABS, placeTabHref, type PlaceTab } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { PLACE_TAB_META } from "./place-tab-meta";

const STRIP: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "bids", "gifts", "payouts"];

export function AnalyticsTabs({ placeId }: { placeId: string }) {
  const tab = usePlaceTab();
  const flags = usePlaceTabFlags();
  const tabs = STRIP.filter((k) => k !== "bids" || flags.bids);
  const locked = usePaymentsLocked(placeId);
  return (
    <nav aria-label="Analytics" className="-mx-1 -mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {tabs.map((k) => {
        const on = k === tab;
        const lock = locked && PAYMENTS_LOCKED_TABS.includes(k);
        return (
          <Link
            key={k}
            href={placeTabHref(placeId, k)}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors",
              on ? "bg-foreground text-paper" : "bg-card border-border text-foreground hover:bg-muted border",
              FOCUS_RING_CLASS,
            )}
          >
            {lock ? <LockSimpleIcon size={14} weight="bold" aria-label="Locked" /> : null}
            {PLACE_TAB_META[k].label}
          </Link>
        );
      })}
    </nav>
  );
}
