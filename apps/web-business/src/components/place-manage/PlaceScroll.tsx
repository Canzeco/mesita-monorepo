"use client";

import { ProfileTab } from "@/components/place-manage/ProfileTab";
import { usePlaceTab } from "@/lib/place-tab";
import { MONITOR_TABS } from "@/lib/routes";

// The profile editor stays mounted on every tab. Leaving /profile used to
// unmount it, and the section cleanup wiped the draft. Off Profile the form
// is hidden and inert so it cannot take focus.
// `staff` reaches the Google Reviews card at the foot of the editor.
export function PlaceScroll({ children, staff = false }: { children: React.ReactNode; staff?: boolean }) {
  const tab = usePlaceTab();
  const onProfile = tab === "profile";
  // ADMIN IS WIDE TOO (Pato, 2026-11-30, MESITA-5337: "use the whole page.
  // those 3 columns look like shit"): its masonry spans the page.
  // GENERAL IS WIDE TOO (Pato, 2026-12-07, MESITA-6301: the centred column
  // left a gap under the title; he chose full width).
  const wide = onProfile || tab === "admin" || tab === "general" || (tab !== null && MONITOR_TABS.includes(tab));
  // No overflow here: the window scrolls. An overflow box with no height never
  // scrolls, and the sticky save bars inside stuck to it (MESITA-4922).
  return (
    <div className="pb-8">
      <div className={onProfile ? undefined : "hidden"} inert={!onProfile}>
        <ProfileTab staff={staff} />
      </div>
      {/* Monitor is full width (Pato, 2026-11-24, MESITA-4926: "all monitor
          events, only configuration is not full width"), as Profile is. The
          Manage pages sit in Offers' centred column (MESITA-4790). */}
      {/* Payments is two columns on a wide screen (Pato, 2026-12-06,
          MESITA-6279: "if you need to use 2 columns, then use 2 columns"). */}
      <div className={wide ? undefined : tab === "payments" ? "mx-auto w-full max-w-7xl" : "mx-auto w-full max-w-3xl"}>{children}</div>
    </div>
  );
}
