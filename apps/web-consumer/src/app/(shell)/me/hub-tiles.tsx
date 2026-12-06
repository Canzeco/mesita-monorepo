import { KeptScroll } from "@/components/consumer/nav/KeptScroll";
import { Fragment, type ReactNode } from "react";
import {
  Bell,
  CreditCard,
  Gem,
  HandCoins,
  Heart,
  Phone,
  Settings as SettingsIcon,
  Ticket,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Instagram } from "@/components/shared/instagram-icon";
import { href } from "@/lib/routes/href";
import { DestGrid, type DestShape } from "./profile-sections";

// ─── Me's cells and the page they sit on ──────────────────────────────────────
//
// ONE SOURCE FOR THE HUB (Pato, MESITA-2701: "the placeholders must be
// similar to the page you are loading, like the sizes"). ProfileClient draws
// these cells as DestTiles; (hub)/loading.tsx draws the same cells as
// DestTileSkeletons in the same shapes, printing their words as themselves,
// so nothing jumps when the page lands. The cells, their order, the grid and
// the scroller are written once, here.
//
// TWO UP: each cell is the icon chip beside its title (MESITA-3469), ten
// cells with Settings closing the grid as one cell like the rest
// (MESITA-4673). The order is Pato's (MESITA-5346), read left to right in
// pairs (the Welcome cell left with the Welcome voucher, MESITA-6212):
//
//   Profile · Liked / Phone · Instagram / Method · Notifications /
//   Tickets · Plan / Settings
//
// Partners joins as a full-width row when the program is on (MESITA-5790,
// see ME_HUB_PARTNERS below). Method opens /me/methods. There is no Share
// cell (MESITA-5346); /share redirects to /me (MESITA-5444).
// route-structure T8 pins the cells.
//
// A PLAIN MODULE, NOT A CLIENT ONE: (hub)/loading.tsx is a server component
// and reads these cells directly. It never hands an Icon to a client
// component (a function cannot cross that line, MESITA-2129); it passes the
// words only.
//
// NO TILE PRINTS A GUEST FACT (Pato, MESITA-2607: "in the boxes below don't
// display anything of info of the user ... don't display info
// preliminarily"). The header card holds the four facts; every summary is a
// static description of what its page holds.
//
/** One cell: a destination, a route to `/me/<box>`. */
export type HubTile = {
  Icon: LucideIcon;
  title: string;
  /** THREE WORDS OR FEWER (profile-sections.tsx), as its catalog key
   *  (MESITA-5819): the tile reads it in the guest's language; the title
   *  stays English, it names the page. */
  summary: string;
  href: string;
};

/** The grid cells, in reading order; Settings is the last (MESITA-5346:
 *  Profile · Saved / Phone · Instagram / Method · Notifications /
 *  Tickets · Plan / Settings). */
export const ME_HUB_GRID: readonly HubTile[] = [
  // PATO'S ORDER (2026-11-30, MESITA-5346: "Profile Saved / Phone Instagram
  // / ... so on"), two to a row; the rest keep MESITA-5223's order
  // ("Profile. Instagram. / Saved. Method. / Notifications. Tickets. /
  // Plan. Settings"). NO SHARE ("nobody will use it. they will share a place
  // but not mesita directly"); /share redirects to /me. History:
  // MESITA-4736 grouped by topic; MESITA-4863 took Instagram off Me;
  // MESITA-5220 took Bookings (the bar's tab); MESITA-4740 Gift; MESITA-5083
  // Class.
  // PROFILE LEADS (Pato, 2026-09-08). The tile only names the page (MESITA-2607).
  {
    Icon: UserRound,
    title: "Profile",
    summary: "me.hub.profile",
    href: href("meProfile"),
  },
  // SAVED, ITS OWN PAGE (Pato, 2026-12-01, MESITA-5373: "when i click
  // saved, saved must has its own page"). A shortcut to Home on its ❤️ Saved
  // row before (MESITA-4327). Read Liked since MESITA-6041: the heart is
  // one verb, Like, everywhere; the route stays /me/saved.
  {
    Icon: Heart,
    title: "Liked",
    summary: "me.hub.saved",
    href: href("meSaved"),
  },
  // PHONE, ITS OWN CELL AND PAGE (Pato, 2026-11-30, MESITA-5346: "phone
  // must be a modal on its own"): beside Instagram, the two contact facts.
  {
    Icon: Phone,
    title: "Phone",
    summary: "me.hub.phone",
    href: href("mePhone"),
  },
  // INSTAGRAM BACK (MESITA-5223; beside Profile since MESITA-2080, gone with
  // MESITA-4863). The handle is also under the name in the header.
  {
    Icon: Instagram,
    title: "Instagram",
    summary: "me.hub.instagram",
    href: href("meInstagram"),
  },
  // METHOD (Pato, 2026-11-29, MESITA-5223; "Card" since MESITA-4742): the
  // saved card, Apple Pay and Google Pay (/me/methods), which buy
  // vouchers. AN ACTUAL CARD for the icon (MESITA-4706).
  {
    Icon: CreditCard,
    title: "Method",
    summary: "me.hub.method",
    href: href("meMethods"),
  },
  // The Notifications cell wears the red dot (MESITA-3717).
  {
    Icon: Bell,
    title: "Notifications",
    summary: "me.hub.notifications",
    href: href("meNotifications"),
  },
  // Every transaction: Visit, Voucher, Gift, Refund (MESITA-3885).
  {
    Icon: Ticket,
    title: "Tickets",
    summary: "me.hub.tickets",
    href: href("meTicketsVisits"),
  },
  // PLAN (MESITA-3870): Free or Mesita One. A GEM, NOT A CARD (MESITA-4706).
  {
    Icon: Gem,
    title: "Plan",
    summary: "me.hub.plan",
    href: href("mePlan"),
  },
];

/** The last cell: Settings closes the grid (MESITA-2562); a full-width row
 *  under it until MESITA-3465. */
export const ME_HUB_SETTINGS: HubTile = {
  Icon: SettingsIcon,
  title: "Settings",
  summary: "me.hub.settings",
  href: href("meSettings"),
};

// PARTNERS (Pato, 2026-12-04, Genesis I4, MESITA-5790: "a new box in Me,
// next to Profile and Instagram. It opens a short page that explains the
// program: bring new restaurants to Mesita and earn 30%. Default name of the
// box: Partners, with copy aimed at influencers"). Shown only while the
// server's `genesis_partners` is on (consumer-partner-get answers; a 404
// `not_available` keeps Me as it was).
//
// A ROW ACROSS BOTH COLUMNS, under the row that holds Instagram. The grid is
// two up and ten cells with Settings; an eleventh cell would leave Settings
// alone on the last row (the orphan MESITA-4673 accepted only for Settings),
// so Partners is a full-width row, the chip beside its title and summary,
// placed after the pair that holds Instagram: every row above and below it
// stays a pair.
//
//   Profile · Liked / Phone · Instagram / Partners (full width) /
//   Method · Notifications / Tickets · Plan / Settings

/** The Partners row (MESITA-5790): /me/partners. "Partners" stays English
 *  in every language (the glossary). */
export const ME_HUB_PARTNERS: HubTile = {
  Icon: HandCoins,
  title: "Partners",
  summary: "mePartners.hubSummary",
  href: href("mePartners"),
};

/** One thing the hub draws, in reading order: a cell of the grid, or the
 *  Partners row across both columns. */
export type HubEntry = { cell: HubTile; shape: DestShape };

/** Everything the hub draws, in order (Settings last): the grid in this
 *  guest's order, with the Partners row after the pair that holds Instagram
 *  when the program is on. */
export function meHubEntries(partners: boolean): HubEntry[] {
  const cells: HubEntry[] = [...ME_HUB_GRID, ME_HUB_SETTINGS].map((cell) => ({
    cell,
    shape: "cell",
  }));
  if (!partners) return cells;
  const instagram = cells.findIndex((e) => e.cell.href === href("meInstagram"));
  // After Instagram's pair: the first even index past it.
  const at = instagram < 0 ? cells.length - 1 : instagram + 1 + ((instagram + 1) % 2);
  return [...cells.slice(0, at), { cell: ME_HUB_PARTNERS, shape: "row" }, ...cells.slice(at)];
}

// NO GIFT BOX (Pato, 2026-11-21, MESITA-4523: "remove gift from here"):
// Send Gift is a black button on Pay (MESITA-4520). MESITA-4420 to 4476
// had a full-width Gift box under Settings that opened Pay.

/** The hub: the app bar fixed above by flex, then the grid and the Settings
 *  row in their scroller — px-4 on the tiles' 16px edge, pt-3 so the header
 *  card sits one gap (12px) above the tiles. `tile` draws one cell in its
 *  shape: ProfileClient's DestTile, or the fallback's DestTileSkeleton.
 *  `children` lands after the tiles (the fallback's status line). */
export function MeHubFrame({
  bar,
  lead,
  partners = false,
  tile,
  children,
}: {
  bar: ReactNode;
  /** One row above the grid. */
  lead?: ReactNode;
  /** The server's Partners program is on: its row joins the grid
   *  (MESITA-5790). The fallback knows no answer, so it draws none. */
  partners?: boolean;
  tile: (cell: HubTile, shape: DestShape) => ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      {/* THE HEADER IS THE FIRST CARD (Pato, MESITA-4313, picked A): it
          scrolls with the tiles, on their 16px edge, 12px above the grid. */}
      <KeptScroll className="scrollbar-thin-dark flex-1 overflow-y-auto px-4 pt-4 pb-8">
        <div className="flex flex-col gap-3">
          {bar}
          {lead}
          <DestGrid>
            {/* SETTINGS CLOSES THE GRID, one cell like the rest (Pato,
                2026-11-22, MESITA-4673: "settings same size even if
                asymmetric"); it spanned both columns for one deploy
                (MESITA-4670). Partners, when on, is the one row across both
                columns (MESITA-5790). */}
            {meHubEntries(partners).map(({ cell, shape }) =>
              shape === "row" ? (
                <div key={cell.title} className="col-span-2 flex">
                  {tile(cell, shape)}
                </div>
              ) : (
                <Fragment key={cell.title}>{tile(cell, shape)}</Fragment>
              ),
            )}
          </DestGrid>
        </div>
      </KeptScroll>
      {children}
    </div>
  );
}
