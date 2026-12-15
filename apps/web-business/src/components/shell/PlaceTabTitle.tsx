"use client";

// The open place page's header (MESITA-3151; the band since MESITA-3232): its
// name and one line. The place's name and your role are in the side menu.

import { usePlaceTab } from "@/lib/place-tab";
import { PageHeader } from "./Page";
import { HEADER_ACTIONS_ID } from "./HeaderActions";
import { PLACE_TAB_META } from "./place-tab-meta";
import { useT } from "@/i18n/useT";
import { MONITOR_TABS } from "@/lib/routes";
import { PERIOD_SLOT_ID } from "./HeaderActions";

export function PlaceTabTitle({ right }: { right?: React.ReactNode }) {
  // Bids and Past bids are tabs only while the `bids` flag is on (the guard
  // is in placeTabFromPathname, MESITA-5661): off, their address is a 404
  // like any unknown one, with no header.
  const t = useT();
  const tab = usePlaceTab();
  if (!tab) return null;
  // Each Activity page is its own menu row and wears its own name
  // (MESITA-6846); they share the period, whose picker portals in under the
  // header (PeriodPicker).
  const performance = MONITOR_TABS.includes(tab);
  const label = PLACE_TAB_META[tab].label;
  // The name stays English; its one line reads in the owner's language (MESITA-5832).
  const sub = t(`tabs.${tab}`);
  // The slot a page portals its actions into (HeaderActions, MESITA-4555).
  return (
    <>
    <PageHeader
      title={label}
      sub={sub}
      right={
        // No buttons, no row: an empty slot leaves no gap under the title on a
        // phone, where the buttons wrap below it (MESITA-6550).
        <div className="flex flex-wrap items-center gap-2 [&:not(:has(>:not(:empty)))]:hidden">
          {right}
          <div id={HEADER_ACTIONS_ID} className="flex flex-wrap items-center gap-2" />
        </div>
      }
    />
    {performance ? <div id={PERIOD_SLOT_ID} className="mb-4 flex empty:hidden sm:mb-6 *:flex-1 md:*:flex-none" /> : null}
    </>
  );
}
