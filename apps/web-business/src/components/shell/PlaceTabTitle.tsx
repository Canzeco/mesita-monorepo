"use client";

// The open place page's header (MESITA-3151; the band, MESITA-3232): its
// name and one line. The place's name and your role are in the side menu.

import { usePlaceTab } from "@/lib/place-tab";
import { PageHeader } from "./Page";
import { HEADER_ACTIONS_ID } from "./HeaderActions";
import { ACTIVITY_META, PLACE_TAB_META } from "./place-tab-meta";
import { ActivityTabs } from "./ActivityTabs";
import { usePaymentsLocked } from "@/lib/shell-place";
import { useT } from "@/i18n/useT";
import { MONITOR_TABS } from "@/lib/routes";

export function PlaceTabTitle({ placeId, onboarded, right }: { placeId: string; onboarded: boolean; right?: React.ReactNode }) {
  // Bids and Past bids are tabs only while the `bids` flag is on (the guard
  // is in placeTabFromPathname, MESITA-5661): off, their address is a 404
  // like any unknown one, with no header.
  const t = useT();
  const tab = usePlaceTab();
  const locked = usePaymentsLocked(placeId, onboarded);
  if (!tab) return null;
  // Activity is one page (MESITA-7147): its sub-pages share its name and the
  // pills, and each keeps its own line. Locked, every sub-page is the same one
  // panel (PaymentsLock), so there are no pills to pick from.
  const activity = MONITOR_TABS.includes(tab);
  const { label } = activity ? ACTIVITY_META : PLACE_TAB_META[tab];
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
    {activity && !locked ? <ActivityTabs placeId={placeId} tab={tab} /> : null}
    </>
  );
}
