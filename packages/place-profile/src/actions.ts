import type { MouseEvent, ReactNode } from "react";

import type { PlaceDetail } from "./place-detail";
import type { RewardsSection } from "./rewards-section";

export type { RewardsSection };

type PlaceMenuItem = PlaceDetail["products"]["menu"][number];

/** A button a visitor on the web cannot use: it wears a small phone mark
 *  and opens the app (MESITA-6437, the browse-only guest web). */
export type NeedsAppKey = "save" | "reserve" | "offers" | "credits";

/** Optional member actions. A missing callback renders the control and does
 *  not run it. The consumer passes the live ones; the Business preview passes none. */
export type PlaceActions = {
  onSave?: () => void;
  saved?: boolean;
  onContact?: () => void;
  onShare?: () => void;
  /** More, the fifth tile (MESITA-8120): the menu of the place's actions:
   *  claim, upgrade, report. Absent, the tile is drawn and inert, unless
   *  `moreHidden`. */
  onMore?: () => void;
  /** No More tile: the host has no menu for this place. */
  moreHidden?: boolean;
  onReserve?: () => void;
  /** The place takes a bid NOW (MESITA-7775): the host's bids read
   *  (consumer-bids-list) lists it with a bid left. Only then, where the
   *  place sells no voucher, the bonus button is the bid's. The place read's
   *  `bids` is only the flag and the place's switch and never decides: a
   *  place it names may have no Stripe account that charges. Absent (the
   *  guest web, which has no sign-in and so no bids read; the previews): no
   *  Bid Bonus. */
  takesBids?: boolean;
  /** The guest's live reservation here (MESITA-3640): a guest holds at most
   *  one per place. Since MESITA-4404 it takes the Reserve tile's place, red,
   *  Booking or Booked; a tap runs `onReserve` (`onOpen` without one).
   *  `weekday` ("Fri"), `date` ("13 Nov") and `time` ("21:00") are the
   *  host's words, on the place's clock. Absent or null: the Reserve tile. */
  reservation?: { weekday: string; date: string; time: string; confirmed: boolean; onOpen: () => void } | null;
  onOpenMenu?: (menu: PlaceMenuItem) => void;
  onOpenLink?: (url: string) => void;
  /** The host's list-vouchers read has not answered yet (MESITA-3388): the
   *  Rewards rows keep their colour and show a bone where Buy goes. */
  vouchersLoading?: boolean;
  /** The Social tab's body (MESITA-3417): this place's activity, read and
   *  drawn by the host; called only while the tab is open. Absent (the Business
   *  Preview, a Google-only card), the tab shows an empty screen. */
  renderSocial?: () => ReactNode;
  /** The Offers tile's voucher slides (MESITA-3412, MESITA-4151): open the
   *  host's Offers page at a section. Absent, the tile is inert (the Business preview). */
  onOpenRewards?: (section: RewardsSection) => void;
  /** The Credits box (MESITA-5142): opens the guest's Loyalty Card at this
   *  place; signed out, the host's sign gate. Absent, the box is inert
   *  (the Business preview). */
  onOpenCredits?: () => void;
  /** THE GUEST WEB (MESITA-6437): the tiles named in `keys` wear a small
   *  phone mark (their handlers open the app), and `note` ("Opens in the
   *  Mesita app", in the host's language) is said once under the Reserve ·
   *  Offers row. Absent everywhere else: nothing changes for other hosts. */
  needsApp?: { keys: readonly NeedsAppKey[]; note: string };
};

export function inertButtonProps(live: boolean): {
  tabIndex?: -1;
  "aria-disabled"?: true;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
} {
  if (live) return {};
  return {
    tabIndex: -1,
    "aria-disabled": true,
    onClick: (event) => event.preventDefault(),
  };
}
