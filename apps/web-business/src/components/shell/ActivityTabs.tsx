"use client";

// Activity's sub-pages (MESITA-7147, Pato 2026-12-16: six menu rows
// overwhelm): a row of tabs under the header, with the period at its end
// (PeriodPicker portals into PERIOD_SLOT_ID). Each tab is a link, since every
// sub-page is its own read with its own address. Bids only with its flag
// (MESITA-6544), and then after Vouchers (Pato, 2026-12-21, MESITA-7644:
// "in activity send bids after vouchers"; it led since MESITA-7596). Every
// page has its tab from day one (MESITA-7228).
//
// MESITA-7634 (Pato, 2026-12-21: "that bars selector at the top look like
// shit"): words on a hairline, the open one underlined, never a grey track of
// boxed pills; no padlocks (the money pages explain themselves with one
// panel). On a phone the row scrolls sideways under the period, one line,
// never a select.

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { placeTabHref, type PlaceTab } from "@/lib/routes";
import { PERIOD_SLOT_ID } from "./HeaderActions";
import { TAB_ROW_CLASS, tabClass } from "./PerformanceTabs";
import { PLACE_TAB_META } from "./place-tab-meta";
import { useT } from "@/i18n/useT";

const TABS: readonly PlaceTab[] = ["customers", "views", "bookings", "visits", "vouchers", "gifts", "payouts"];

export function ActivityTabs({ placeId, tab }: { placeId: string; tab: PlaceTab }) {
  const t = useT();
  const flags = usePlaceTabFlags();
  const base: readonly PlaceTab[] = flags.bids ? TABS.flatMap((k) => (k === "vouchers" ? [k, "past-bids" as const] : [k])) : TABS;
  // Card payments has no tab; when a link reached it, the row names it last.
  const tabs = base.includes(tab) || tab === "likes" ? base : [...base, tab];
  const lit = tab === "likes" ? "views" : tab;
  // On a phone the open tab may sit past the edge: bring it into the row.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on) return;
    if (on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth || on.offsetLeft < row.scrollLeft) row.scrollLeft = on.offsetLeft - 16;
  }, [lit]);
  return (
    <div className="border-hairline mb-ds-lg flex flex-col-reverse gap-ds-sm border-b sm:mb-ds-2xl md:flex-row md:items-center md:gap-ds-2xl">
      <nav ref={nav} aria-label={t("monitor.label.activity")} className={TAB_ROW_CLASS}>
        {tabs.map((k) => (
          <Link key={k} href={placeTabHref(placeId, k)} aria-current={k === lit ? "page" : undefined} className={tabClass(k === lit)}>
            {PLACE_TAB_META[k].label}
          </Link>
        ))}
      </nav>
      <div id={PERIOD_SLOT_ID} className="flex shrink-0 empty:hidden md:ml-auto" />
    </div>
  );
}
