"use client";

// The open place page's header (MESITA-3151; the band since MESITA-3232): its
// name and one line. The place's name and your role are in the side menu.

import { usePathname } from "next/navigation";
import { placeTabFromPathname } from "@/lib/routes";
import { PageHeader } from "./Page";
import { HEADER_ACTIONS_ID } from "./HeaderActions";
import { PLACE_TAB_META } from "./place-tab-meta";

export function PlaceTabTitle({ right, onboard = false }: { right?: React.ReactNode; onboard?: boolean }) {
  const tab = placeTabFromPathname(usePathname());
  // Onboard is a page only while its flag is on (MESITA-5597): off, its
  // address is a 404 like any unknown one, with no header.
  if (!tab || (tab === "onboard" && !onboard)) return null;
  const { label, sub } = PLACE_TAB_META[tab];
  // The slot a page portals its actions into (HeaderActions, MESITA-4555).
  return (
    <PageHeader
      title={label}
      sub={sub}
      right={
        <div className="flex flex-wrap items-center gap-2">
          {right}
          <div id={HEADER_ACTIONS_ID} className="flex flex-wrap items-center gap-2" />
        </div>
      }
    />
  );
}
