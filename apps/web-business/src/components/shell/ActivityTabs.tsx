"use client";

// Activity's sub-pages (MESITA-7147, Pato 2026-12-16: six menu rows
// overwhelm, "the way Profile has Basics, Photos, Location"): Profile's row of
// pills under the header, with the period at its end (PeriodPicker portals
// into PERIOD_SLOT_ID). Below `md` the pills are Profile's black select beside
// the period. Each pill is a link, since every sub-page is its own read with
// its own address. Bids only with its flag (MESITA-6544). Until the place
// turns payments on, only Customers and Views (MESITA-7223).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { PAYMENTS_LOCKED_TABS, placeTabHref, type PlaceTab } from "@/lib/routes";
import { PERIOD_SLOT_ID } from "./HeaderActions";
import { PILL_ROW_CLASS, PillSelect, pillClass } from "./PerformanceTabs";
import { PLACE_TAB_META } from "./place-tab-meta";

const PILLS: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "past-bids", "gifts", "payouts"];

export function ActivityTabs({ placeId, tab, locked }: { placeId: string; tab: PlaceTab; locked: boolean }) {
  const router = useRouter();
  const flags = usePlaceTabFlags();
  const pills = PILLS.filter((k) => (k !== "past-bids" || flags.bids) && !(locked && PAYMENTS_LOCKED_TABS.includes(k)));
  return (
    <div className="mb-4 flex items-center justify-between gap-2.5 sm:mb-6 md:gap-6">
      <nav aria-label="Activity" className={PILL_ROW_CLASS}>
        {pills.map((k) => (
          <Link key={k} href={placeTabHref(placeId, k)} aria-current={k === tab ? "page" : undefined} className={pillClass(k === tab)}>
            {PLACE_TAB_META[k].label}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label="Activity page"
        className="min-w-0 flex-1 md:hidden"
        value={tab}
        // A page with no pill (Card payments, a locked one) that a link
        // reached: its select still names it.
        options={(pills.includes(tab) ? pills : [...pills, tab]).map((k) => [k, PLACE_TAB_META[k].label])}
        onPick={(k) => router.push(placeTabHref(placeId, k))}
      />
      <div id={PERIOD_SLOT_ID} className="flex min-w-0 flex-1 empty:hidden *:flex-1 md:flex-none md:*:flex-none" />
    </div>
  );
}
