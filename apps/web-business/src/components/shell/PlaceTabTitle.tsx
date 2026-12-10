"use client";

// The open place page's header (MESITA-3151; the band since MESITA-3232): its
// name and one line. The place's name and your role are in the side menu.

import { usePlaceTab } from "@/lib/place-tab";
import { PageHeader } from "./Page";
import { HEADER_ACTIONS_ID } from "./HeaderActions";
import { PLACE_TAB_META } from "./place-tab-meta";
import { useT } from "@/i18n/useT";

export function PlaceTabTitle({ right }: { right?: React.ReactNode }) {
  // Onboard is a tab only while its flag is on (MESITA-5597; the guard is in
  // placeTabFromPathname, MESITA-5661): off, its address is a 404 like any
  // unknown one, with no header.
  const t = useT();
  const tab = usePlaceTab();
  if (!tab) return null;
  const { label } = PLACE_TAB_META[tab];
  // The name stays English; its one line reads in the owner's language (MESITA-5832).
  const sub = t(`tabs.${tab}`);
  // The slot a page portals its actions into (HeaderActions, MESITA-4555).
  return (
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
  );
}
