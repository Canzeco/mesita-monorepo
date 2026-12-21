"use client";

// Activity's sub-pages (MESITA-7147, Pato 2026-12-16: six menu rows
// overwhelm, "the way Profile has Basics, Photos, Location"): Profile's row of
// pills under the header, with the period at its end (PeriodPicker portals
// into PERIOD_SLOT_ID). Below `md` the pills are Profile's black select beside
// the period. Each pill is a link, since every sub-page is its own read with
// its own address. Bids only with its flag (MESITA-6544), and then first
// (MESITA-7596, Pato 2026-12-21: bids back in the MVP). Every page has
// its pill from day one (Pato, 2026-12-17, MESITA-7228): until the place turns
// payments on, the money ones wear a padlock and open PaymentsLock's panel.

import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { PAYMENTS_LOCKED_TABS, placeTabHref, type PlaceTab } from "@/lib/routes";
import { PERIOD_SLOT_ID } from "./HeaderActions";
import { PILL_ROW_CLASS, PillSelect } from "./PerformanceTabs";
import { pillClass } from "@/lib/ui-classes";
import { PLACE_TAB_META } from "./place-tab-meta";
import { useT } from "@/i18n/useT";

const PILLS: readonly PlaceTab[] = ["customers", "views", "bookings", "visits", "vouchers", "gifts", "payouts"];

export function ActivityTabs({ placeId, tab, locked }: { placeId: string; tab: PlaceTab; locked: boolean }) {
  const t = useT();
  const router = useRouter();
  const flags = usePlaceTabFlags();
  const pills: readonly PlaceTab[] = flags.bids ? ["past-bids", ...PILLS] : PILLS;
  return (
    <div className="mb-ds-lg flex items-center justify-between gap-ds-md sm:mb-ds-2xl md:gap-ds-2xl">
      <nav aria-label={t("monitor.label.activity")} className={PILL_ROW_CLASS}>
        {pills.map((k) => (
          <Link key={k} href={placeTabHref(placeId, k)} aria-current={k === tab ? "page" : undefined} className={pillClass(k === tab)}>
            {PLACE_TAB_META[k].label}
            {locked && PAYMENTS_LOCKED_TABS.includes(k) ? <LockSimpleIcon size={14} weight="bold" aria-label={t("monitor.label.locked")} className="inline-block align-[-2px]" /> : null}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label={t("monitor.label.activityPage")}
        className="min-w-0 flex-1 md:hidden"
        value={tab}
        // Card payments has no pill; when a link reached it, the select names it.
        options={(pills.includes(tab) ? pills : [...pills, tab]).map((k) => [k, PLACE_TAB_META[k].label])}
        onPick={(k) => router.push(placeTabHref(placeId, k))}
      />
      <div id={PERIOD_SLOT_ID} className="flex min-w-0 flex-1 empty:hidden *:flex-1 md:flex-none md:*:flex-none" />
    </div>
  );
}
