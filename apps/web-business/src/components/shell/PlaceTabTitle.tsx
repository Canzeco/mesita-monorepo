"use client";

// The open place page's header (MESITA-3151; the band, MESITA-3232): its
// name, its controls, its sub-pages and one line, all in the one PageHeader
// (MESITA-7676). With sub-pages the line is the open one's, under the bar
// (MESITA-7690). The place's name and your role are in the side menu.

import { usePlaceTab } from "@/lib/place-tab";
import { PageHeader } from "./Page";
import { HEADER_ACTIONS_ID, PERIOD_SLOT_ID } from "./HeaderActions";
import { usePathname } from "next/navigation";
import { ACTIVITY_META, PLACE_TAB_META, PREPAID_META } from "./place-tab-meta";
import { onPrepaid, usePlaceSubPages } from "./place-sub-pages";
import { useT } from "@/i18n/useT";
import { BUSINESS_TABS, MONITOR_TABS } from "@/lib/routes";

export function PlaceTabTitle({ placeId, owner, onboarded }: { placeId: string; owner: boolean; onboarded: boolean }) {
  // Bids and Past bids are tabs only while the `bids` flag is on (the guard
  // is in placeTabFromPathname, MESITA-5661): off, their address is a 404
  // like any unknown one, with no header.
  const t = useT();
  const tab = usePlaceTab();
  const subPages = usePlaceSubPages(placeId, { owner, onboarded });
  const view = (usePathname() ?? "").split("/")[4];
  if (!tab) return null;
  // Activity is one page (MESITA-7147): its sub-pages share its name, and
  // each keeps its own line.
  // Business is one page too (MESITA-8037): Premier and Settings wear its name.
  // Prepaid is Payments' `manage` and `google` pages under its own name
  // (MESITA-8091, MESITA-8112).
  const prepaid = onPrepaid(tab, view);
  const { label } = prepaid ? PREPAID_META : MONITOR_TABS.includes(tab) ? ACTIVITY_META : BUSINESS_TABS.includes(tab) ? PLACE_TAB_META.payments : PLACE_TAB_META[tab];
  // The name stays English; its one line reads in the owner's language (MESITA-5832).
  // Settings for an editor or a viewer is the team and leaving: handing the
  // place over or taking it down is its owner's (MESITA-7699).
  const sub = t(prepaid ? "tabs.line.loyaltyVouchers" : tab === "settings" && !owner ? "tabs.settingsTeam" : `tabs.${tab}`);
  return (
    <PageHeader
      title={label}
      sub={sub}
      subPages={subPages}
      right={
        // The slots a page portals its controls into (HeaderActions,
        // MESITA-4555): the period first (Activity's), then its
        // buttons. No controls, no row: an empty slot leaves no gap under the
        // title on a phone, where they wrap below it (MESITA-6550).
        <div className="flex flex-wrap items-center gap-ds-sm [&:not(:has(>*>*))]:hidden">
          <div id={PERIOD_SLOT_ID} className="flex shrink-0 empty:hidden max-sm:flex-auto" />
          <div id={HEADER_ACTIONS_ID} className="flex flex-wrap items-center gap-ds-sm empty:hidden max-sm:flex-auto" />
        </div>
      }
    />
  );
}
