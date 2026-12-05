import { KeptScroll } from "@/components/consumer/nav/KeptScroll";
import { Fragment, type ReactNode } from "react";
import {
  Bell,
  CircleCheck,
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

// ─── Me's ten cells and the page they sit on ─────────────────────────────────
//
// ONE SOURCE FOR THE HUB (Pato, MESITA-2701: "the placeholders must be
// similar to the page you are loading, like the sizes"). ProfileClient draws
// these cells as DestTiles; (hub)/loading.tsx draws the same cells as
// DestTileSkeletons in the same shapes, printing their words as themselves,
// so nothing jumps when the page lands. The cells, their order, the grid and
// the scroller are written once, here.
//
// THREE UP (Pato, MESITA-3450: "Here in Me do 3 columns for boxes instead of
// 2"). Nine cells fill a 3×3 grid, each one an icon over its title; a third
// of a phone is too narrow for the chip beside the words. Settings is the
// tenth: a full-width row under the grid, in the old row shape, so no cell
// sits alone on a fourth row.
//
// A PLAIN MODULE, NOT A CLIENT ONE: (hub)/loading.tsx is a server component
// and reads these cells directly. It never hands an Icon to a client
// component (a function cannot cross that line, MESITA-2129); it passes the
// words only.
//
// The order is Pato's (MESITA-2562; Support left for Settings, MESITA-2169),
// read left to right in threes since MESITA-3450:
//
//   Profile · Instagram · Class
//   Plan · Notifications · Reservations
//   Favorites · Connector · Share
//   Settings                      (full width)
//
// Share left the bar (MESITA-2871) and came here (MESITA-2887).
//
// TWELVE CELLS, A FULL 3×4 SINCE MESITA-3465 (Pato: "this looks like shit.
// add two other boxes, maybe some for transactions ... or the other 2 boxes
// as pending ... invent something"): Transactions (every money line, real)
// and Cards (saved ways to pay, Soon) sit after Favorites, and Settings is
// the twelfth cell, no longer a full-width row under the grid:
//
//   Profile · Instagram · Class
//   Plan · Notifications · Reservations
//   Favorites · Transactions · Cards
//   Connector · Share · Settings
//
// THIRTEEN SINCE MESITA-3517: Refunds sits after Cards, the money cells
// together, and Settings closes the page across both columns, so no cell
// sits alone on the last row (two columns since MESITA-3469):
//
//   Profile · Instagram / Class · Plan / Notifications · Reservations /
//   Favorites · Transactions / Cards · Refunds / Connector · Share /
//   Settings (full width)
//
// NINE SINCE MESITA-3855 (Pato, 2026-11-14: "Home Search Pay Share Me"):
// Activity left the bar, so its Notifications, Reservations and Tickets are
// Me's pages; Share went to the bar, so Settings closed the grid alone.
//
// ELEVEN SINCE MESITA-3867 (Pato, 2026-11-14: "share also here even if
// redundant i don't care"; then "add MCP here with soon, before settings"):
// a Share cell, a jump to the bar's Share tab (/share), and MCP back as a
// Soon cell (it left Me under MESITA-3771), then Settings alone at the left:
//
//   Profile · Instagram / Class · Plan /
//   Notifications · Reservations / Gift · Tickets /
//   Share · MCP (Soon) / Settings
//
// TEN SINCE MESITA-3880 (Pato, 2026-11-14: "remove share button from here
// is redundant"): the Share cell left, the bar's Share tab stays, and MCP
// and Settings share the last row:
//
//   Profile · Instagram / Class · Plan /
//   Notifications · Reservations / Gift · Tickets /
//   MCP (Soon) · Settings
//
// Then Tickets before Gift (MESITA-3885), and the boxes show their state:
// see DestTile's TileState and ProfileClient.
//
// SHARE REPLACES GIFT (MESITA-3940, Pato: "here add share instead of gift"):
//
//   Profile · Instagram / Class · Plan /
//   Notifications · Reservations / Tickets · Share /
//   MCP (Soon) · Settings
//
// CLASS LEFT (MESITA-4306, Pato, 2026-11-17: "LETS REMOVE THE CLASS. MAYBE
// WE CAN RETURN THEM IN THE FUTURE"): nine cells, Settings closing them:
//
//   Profile · Instagram / Plan · Notifications /
//   Reservations · Tickets / Share · Integrations /
//   Settings
//
// GIFT ACROSS BOTH COLUMNS (MESITA-4420, Pato, 2026-11-18: "add gift being
// double size / two colums for gift"): /me/gift is back on Me as a
// full-width row (chip beside title and summary). It led the grid, then
// closes the page under Settings (MESITA-4424: "Gift must be at the
// bottom"). Share stays:
//
//   Profile · Instagram / Plan · Saved / Notifications · Reservations /
//   Tickets · Share / Integrations · Settings /
//   Gift (full width)
//
// CLASS BACK, INTEGRATIONS INTO SETTINGS (MESITA-4657, Pato 2026-11-22):
//
//   Profile · Instagram / Class · Plan / Notifications · Reservations /
//   Saved · Tickets / Share · Settings
//
// route-structure T8 pins them.
//
// NO TILE PRINTS A GUEST FACT (Pato, MESITA-2607: "in the boxes below don't
// display anything of info of the user ... don't display info
// preliminarily"). The header card holds the four facts; every summary is a
// static description of what its page holds.
//
// WELCOME IS THE ONE EXCEPTION (Pato, 2026-12-04, Genesis C2, MESITA-5748:
// "the Me page gets one more box in its grid, named Welcome, one word"). Its
// cell says whether the guest's three-item list is complete: the number
// still to do, or a check. So its place moves too: first in the grid while
// any of the three is missing, last before Settings once all are done (it
// stays, because losing an item reopens it). `meHubGrid` holds that order;
// never the header.

/** One cell: a destination, a route to `/me/<box>`. */
export type HubTile = {
  Icon: LucideIcon;
  title: string;
  /** THREE WORDS OR FEWER (profile-sections.tsx), as its catalog key
   *  (MESITA-5819): the tile reads it in the guest's language; the title
   *  stays English, it names the page. */
  summary: string;
  href: string;
  /** Opens nothing yet: a Soon pill, no link (Plan, MESITA-3855). */
  soon?: boolean;
};

/** The grid cells, in reading order; Settings is the last (MESITA-5346:
 *  Profile · Saved / Phone · Instagram / Method · Notifications /
 *  Tickets · Plan / Settings). */
export const ME_HUB_GRID: readonly HubTile[] = [
  // WELCOME LEADS WHILE ITS LIST IS OPEN (MESITA-5748), the order a guest
  // with nothing done sees and the fallback draws; `meHubGrid(true)` moves
  // it to the end. "Welcome" stays English in every language.
  {
    Icon: CircleCheck,
    title: "Welcome",
    summary: "me.hub.welcome",
    href: href("meWelcome"),
  },
  // PATO'S ORDER (2026-11-30, MESITA-5346: "Profile Saved / Phone Instagram
  // / ... so on"), two to a row; the rest keep MESITA-5223's order
  // ("Profile. Instagram. / Saved. Method. / Notifications. Tickets. /
  // Plan. Settings"). NO SHARE ("nobody will use it. they will share a place
  // but not mesita directly"); /share stays a live address. History:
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
  // row before (MESITA-4327).
  {
    Icon: Heart,
    title: "Saved",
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
  // saved card, Apple Pay and Google Pay (/wallet/methods), which buy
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

/** The grid in the order this guest sees (MESITA-5748): Welcome first while
 *  its list is open, last before Settings once the three are done. */
export function meHubGrid(welcomeDone: boolean): readonly HubTile[] {
  if (!welcomeDone) return ME_HUB_GRID;
  const welcome = ME_HUB_GRID.filter((cell) => cell.href === href("meWelcome"));
  const rest = ME_HUB_GRID.filter((cell) => cell.href !== href("meWelcome"));
  return [...rest, ...welcome];
}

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
// stays a pair, whether Welcome leads or closes the grid.
//
//   Welcome · Profile / Saved · Phone / Instagram · Method /
//   Partners (full width) / Notifications · Tickets / Plan · Settings
//
//   Profile · Saved / Phone · Instagram / Partners (full width) /
//   Method · Notifications / Tickets · Plan / Welcome · Settings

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
export function meHubEntries(welcomeDone: boolean, partners: boolean): HubEntry[] {
  const cells: HubEntry[] = [...meHubGrid(welcomeDone), ME_HUB_SETTINGS].map((cell) => ({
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
  welcomeDone = false,
  partners = false,
  tile,
  children,
}: {
  bar: ReactNode;
  /** One row above the grid. */
  lead?: ReactNode;
  /** The guest's Welcome list is complete: its cell goes last (MESITA-5748).
   *  The fallback knows no guest, so it draws the open order. */
  welcomeDone?: boolean;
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
            {meHubEntries(welcomeDone, partners).map(({ cell, shape }) =>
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
