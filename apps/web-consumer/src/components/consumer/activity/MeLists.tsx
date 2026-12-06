"use client";

// ME'S THREE LISTS (Pato, 2026-11-14, MESITA-3855: "We are going to remove
// Activity too … Notifications, Reservations … Tickets includes the list of
// all the transactions: there are 4 types of tickets"). They were the bar's
// Activity tab and its chips (MESITA-3631, MESITA-3697, MESITA-3769) until
// Activity left the bar; each is a page under Me now, wearing Screen:
//
//   /me/notifications   events: NotificationsList, one size of row; the
//                       big "Next up" ticket above it left in MESITA-4053
//                       (a booking row's View opens the reservation)
//   /reservations/*     Bookings: Upcoming, Past, Calendar
//   /me/tickets         every ticket under the day it happened, newest
//                       first; a waiter's bill still open sits above them in
//                       its own "Open now" card with its button (MESITA-3865).
//                       A ticket is money that moved (MESITA-3997): a bill
//                       cancelled or expired is never one, and the guest's
//                       own bill waiting for its signature lives on Pay. The
//                       tabs Vouchers · Visits · Gifts are always there
//                       (MESITA-4623); a tab is the list, /me/tickets/<kind>,
//                       bare /me/tickets is Visits:
//     Vouchers  credits bought, bonuses
//     Visits    the guest's tabs (consumer-visits-list) AND the
//               payments. A payment that paid a tab is written on that
//               Visit's card (one meal, one ticket); any other payment is
//               its own ticket
//     Gifts     every gift sent or received, sender → receiver
//               (GiftTickets, MESITA-4036; Gifts-In and Gifts-Out before)
//   /me/settings/refunds  purchases refunded: RefundsPage, a Settings page
//                       since MESITA-4402, no longer a Tickets tab
//
// Every source loads on mount and fails on its own; a chip's count shows only
// once its sources answered. Nothing here computes a balance: it lists and
// formats what the server sent.

import { useEffect, useMemo, useState } from "react";
import { PANEL_CLASS } from "@/components/shared/Panel";
import { usePathname } from "next/navigation";
import {
  BadgeDollarSign,
  CalendarCheck,
  CalendarDays,
  Clock,
  Gift,
  HandCoins,
  History,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { CalendarPanel } from "@/components/consumer/me/CalendarModal";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { BrandHeader } from "@/components/consumer/ModeTabs";
import { NotificationsList } from "@/components/consumer/NotificationsClient";
import { EmptyState } from "@/components/shared/EmptyState";
import { GiftTickets } from "./GiftTickets";
import { cn } from "@/lib/utils";
import {
  apiListReservations,
  RESERVATIONS_KEY,
  type EFReservationRow,
} from "@/lib/api/reservations";
import { apiListVisits, type GuestVisit } from "@/lib/api/tab";
import { apiGetWallet, WALLET_CACHE_KEY, type Wallet } from "@/lib/api/wallet";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { href } from "@/lib/routes/href";
import { ticketsHref, type TicketKind } from "@/lib/ticket-kinds";
import { reportError } from "@/lib/report-error";
import { toast } from "@/lib/toast";
import { toReservationItem } from "@/lib/reservations-adapter";
import { isOver } from "@/lib/reservation-status";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";
import { useSayLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import {
  join,
  SCOPED_TITLE,
  visitRows,
  walletRows,
  type ListType,
  type Row,
} from "@/lib/ticket-rows";
import {
  ActivityRow,
  ActivityRows,
  ActivityRowsSkeleton,
} from "./ActivityRow";
import { say } from "@/i18n/say";

/** Each reservations read brings at most this many (the EF's cap). */
const RESERVATIONS_PAGE = 100;
const TTL = 2 * 60 * 1000;

// ─── Reservations ───────────────────────────────────────────────────────────

/** `full`: the half whose read came back at the cap, so older ones may sit
 *  on the server unread; its list says it shows only the latest. */
type ReservationsRead = {
  rows: EFReservationRow[];
  full: Record<ReservationHalf, boolean>;
};

function reservationRows(rows: EFReservationRow[], nowMs: number, t: TFunction): Row[] {
  return rows.map((row) => {
    const item = toReservationItem(row, nowMs);
    const at = item.reservedAt ?? row.reserved_at;
    // ONE STATUS, ROW AND PAGE ALIKE, FROM THE CATALOG (MESITA-5282,
    // MESITA-5314, MESITA-5580): the row wears the page's status. A confirmed
    // table stays Confirmed and Upcoming for the 4 hours after its time
    // (you're still at the table) and reads Completed after; a booking whose
    // time came reads Expired.
    const status = item.status;
    // Upcoming until the catalog says nothing more happens to it.
    const upcoming = !isOver(status.key);
    return {
      key: `r-${row.id}`,
      type: "reservations",
      kind: "reservation",
      at,
      upcoming,
      place: item.placeName,
      photo: item.placePhoto,
      status,
      // ONE LINE OF FACTS (MESITA-5215, Pato 2026-11-29: "a bit better design
      // here too. more modular"): when and how many, under the place; the
      // reference number lives on the reservation's own page.
      big: "",
      line: join(item.when, t("bookings.list.people", { count: item.partySize })),
      // OVER, SAID LIKE CANCELLED (MESITA-4125): dimmed.
      dim: !upcoming,
      href: href("reservation", { id: row.id }),
    };
  });
}

// ─── Ordering ───────────────────────────────────────────────────────────────

/** Rows a ticket list shows at first, and adds per Load more (MESITA-4595). */
const PAGE = 10;

function ordered(rows: Row[]): { upcoming: Row[]; past: Row[] } {
  const t = (r: Row) => (r.at ? Date.parse(r.at) : 0);
  const upcoming = rows.filter((r) => r.upcoming).sort((a, b) => t(a) - t(b));
  const past = rows.filter((r) => !r.upcoming).sort((a, b) => t(b) - t(a));
  return { upcoming, past };
}

// ─── The reads ──────────────────────────────────────────────────────────────

/** Me › Reservations' read, shared by key with Me's Reservations box
 *  (MESITA-3885). */
export function useReservations() {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  // Live (MESITA-5800): a reservation that changes is read again at once;
  // the tab's one listener drops this list (ReservationEventsProvider).
  const reservations = useCachedQuery<ReservationsRead>(
    RESERVATIONS_KEY,
    async () => {
      const client = getSupabase();
      const [up, past] = await Promise.all([
        apiListReservations(client, {
          scope: "upcoming",
          limit: RESERVATIONS_PAGE,
        }),
        apiListReservations(client, {
          scope: "past",
          limit: RESERVATIONS_PAGE,
        }),
      ]);
      return {
        rows: [...up.reservations, ...past.reservations],
        full: {
          upcoming: up.reservations.length >= RESERVATIONS_PAGE,
          past: past.reservations.length >= RESERVATIONS_PAGE,
        },
      };
    },
    { ttl: TTL },
  );
  useEffect(() => {
    if (reservations.error)
      reportError("me reservations failed", reservations.error);
  }, [reservations.error]);
  // The clock the page judges "upcoming" and "within a day" by: read again
  // each minute and whenever the guest comes back to the tab, so a table
  // whose time passed while the page sat open moves to Past.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    const every = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const rows = useMemo(
    () =>
      reservations.data ? reservationRows(reservations.data.rows, nowMs, t) : null,
    [reservations.data, nowMs, t],
  );
  return { ...reservations, rows, nowMs };
}

// ─── The pages ──────────────────────────────────────────────────────────────

const EMPTY: Record<
  ListType,
  { title: string; action?: { label: string; href: string } }
> = {
  // Catalog keys (MESITA-5821): the list says them with useT().
  reservations: {
    title: "tickets.empty.reservations",
    action: { label: "Find a place", href: href("home") },
  },
  visits: {
    title: "tickets.empty.visits",
    action: { label: "Pay", href: href("payCode") },
  },
  vouchers: {
    title: "tickets.empty.vouchers",
    action: { label: "Find a place", href: href("search") },
  },
  // One Gifts list (MESITA-4036); GiftTickets draws its own empty state.
  gifts: {
    title: "tickets.empty.gifts",
    action: { label: "Send Gift", href: href("walletSend") },
  },
  // Refunds' words since MESITA-3771, kept (MESITA-3782).
  refunds: {
    title: "tickets.empty.refunds",
  },
};

/** Tickets' tabs (MESITA-3893, Pato: "remove all. just Visits. Vouchers.
 *  Gifts"), shown Vouchers · Visits · Gifts (MESITA-4623). Refunds is not
 *  one: it lives under /me/settings/refunds, RefundsPage (MESITA-4402). */
export type TicketTab = "visits" | "vouchers" | "gifts";
// AN ICON ON EACH (MESITA-3900, Pato: "add icons to the top menu here"):
// the ones the page's empty states already wear. Gifts became Gifts-In and
// Gifts-Out (MESITA-3941), hyphenated (MESITA-3949, Pato: "use \"-\""), and
// one Gifts again (MESITA-4036).
const TICKET_TABS: ReadonlyArray<{
  kind: TicketTab;
  label: string;
  icon: LucideIcon;
}> = [
  // VOUCHERS · VISITS · GIFTS (Pato, 2026-11-21, MESITA-4623, the card page
  // and this feed alike). Bare /me/tickets still opens Visits: every link
  // names it.
  { kind: "vouchers", label: "Vouchers", icon: BadgeDollarSign },
  { kind: "visits", label: "Visits", icon: UtensilsCrossed },
  // Stories left with Instagram Stories (MESITA-4766; MESITA-4738 added it).
  { kind: "gifts", label: "Gifts", icon: Gift },
];

/** The tab a /me/tickets address shows: bare is Visits. */
function ticketTabOf(seg: string | undefined): TicketTab {
  if (seg === "vouchers") return "vouchers";
  if (seg === "gifts" || seg === "gifts-in" || seg === "gifts-out")
    return "gifts";
  return "visits";
}

const ICON: Record<ListType, LucideIcon> = {
  reservations: CalendarCheck,
  visits: UtensilsCrossed,
  vouchers: BadgeDollarSign,
  gifts: Gift,
  refunds: HandCoins,
};

/** Full width, a hairline between rows, no box (Tickets MESITA-4595,
 *  Reservations MESITA-4608): the panels a list draws lose their radius and
 *  side and top borders, keeping the hairline under each. */
const FLUSH_ROWS =
  "[&_[data-activity]]:rounded-none [&_[data-activity]]:border-x-0 [&_[data-activity]]:border-t-0 [&_section[aria-label]]:rounded-none [&_section[aria-label]]:border-x-0 [&_section[aria-label]]:border-t-0 [&_[aria-busy]]:rounded-none [&_[aria-busy]]:border-x-0 [&_[aria-busy]]:border-t-0";

/** /me/notifications: what Mesita told you, every row one size (MESITA-4053,
 *  Pato 2026-11-15: "don't put a normal notification like that big one …
 *  keep standard size notifications with view button"). The "Next up"
 *  reservation card that led the page stays on Reservations only. */
export function NotificationsPage() {
  return (
    // FLUSH (MESITA-4607): the rows run edge to edge, no page margin, no box.
    <MeScreen title="Notifications" flush>
      <NotificationsList />
    </MeScreen>
  );
}

/** Bookings' chips, one address each: /reservations/upcoming,
 *  /reservations/past, /reservations/calendar. */
type ReservationHalf = "upcoming" | "past";
/** Bookings' three chips. */
type BookingsTab = ReservationHalf | "calendar";

const BOOKINGS_TABS: ReadonlyArray<{
  kind: BookingsTab;
  label: string;
  icon: LucideIcon;
}> = [
  { kind: "calendar", label: "Calendar", icon: CalendarDays },
  { kind: "upcoming", label: "Upcoming", icon: Clock },
  { kind: "past", label: "Past", icon: History },
];

/** Each half's empty words: an empty Past is a fact, not an invitation to
 *  book; an empty Upcoming keeps "Find a place" (MESITA-3889: it read "No
 *  reservations yet" beside four past ones). The title is a catalog key
 *  (MESITA-5816); the button stays English. */
const EMPTY_HALF: Record<
  ReservationHalf,
  { title: string; action?: { label: string; href: string } }
> = {
  upcoming: {
    title: "bookings.list.emptyUpcoming",
    action: { label: "Find a place", href: href("home") },
  },
  past: {
    title: "bookings.list.emptyPast",
  },
};

export function ReservationsPage() {
  const t = useT();
  const reservations = useReservations();
  // THE CHIP IS THE PATH, as Tickets' is (MESITA-3811).
  const pathname = usePathname() ?? href("reservationsUpcoming");
  const half: BookingsTab = pathname.endsWith("/past")
    ? "past"
    : pathname.endsWith("/calendar")
      ? "calendar"
      : "upcoming";
  const halves = useMemo(
    () => (reservations.rows ? ordered(reservations.rows) : null),
    [reservations.rows],
  );
  const pick = (k: BookingsTab) =>
    window.history.replaceState(
      null,
      "",
      k === "upcoming"
        ? href("reservationsUpcoming")
        : k === "past"
          ? href("reservationsPast")
          : href("reservationsCalendar"),
    );
  return (
    // FLUSH (Pato, 2026-11-21, MESITA-4608: "i don't want a reservations
    // tickets inside a box. just a line dividing"): no page margin, no box.
    // A BAR TAB'S ROOT (MESITA-5055): no Back, as Pay and Me have none.
    <MeScreen title="Bookings" flush noBack header={<BookingsHeader />}>
      <div className={cn("flex min-h-0 flex-1 flex-col", FLUSH_ROWS)}>
        <BookingsBar on={half} onPick={pick} />
        {half === "calendar" ? (
          <CalendarPanel />
        ) : (
        <TicketList
          type="reservations"
          rows={halves ? halves[half] : null}
          ready={!reservations.loading}
          failed={!!reservations.error}
          retry={reservations.reload}
          // THE CAP, SAID (the read brings at most RESERVATIONS_PAGE per
          // half and the EF has no next page): never a silent cut.
          note={
            reservations.data?.full?.[half]
              ? t("bookings.list.latestOnly", { n: RESERVATIONS_PAGE })
              : null
          }
          edge
          empty={{ ...EMPTY_HALF[half], title: t(EMPTY_HALF[half].title) }}
        />
        )}
      </div>
    </MeScreen>
  );
}

/** HOME'S BAND (Pato, 2026-11-29, MESITA-5195: "mesita logo at the left.
 *  reservations word at the right in the header"): Home's white band with
 *  the wordmark, the page's word where Home's location box sits. It was
 *  the centred "Bookings" title with a calendar square at its right. */
function BookingsHeader() {
  return (
    <BrandHeader>
      <h1 className="ml-auto pr-2 text-xl font-semibold tracking-tight">
        Reservations
      </h1>
    </BrandHeader>
  );
}

/** HOME'S SMALL BAR (Pato, 2026-11-29, MESITA-5195: "bookings sections
 *  buttons are tooo big · make buttons smaller as in home · Upcoming, Past,
 *  Calendar"): Home's Nearby · Popular · Social segments, 36px rounded
 *  boxes, white with the hairline ring, the chosen one ink, an icon before
 *  each word. Calendar first, Upcoming a clock (MESITA-5196). Calendar is a
 *  tab like the others since MESITA-5201 ("for calendar don't create an
 *  extra page"); it pushed Me › Integrations › Calendar before. It was
 *  MESITA-3889's 44px grey track with two tabs. `on` null: the loading
 *  frame, nothing chosen. */
function BookingsBar({
  on,
  onPick,
}: {
  on: BookingsTab | null;
  onPick?: (k: BookingsTab) => void;
}) {
  const t = useT();
  const segment = (chosen: boolean) =>
    cn(
      "flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold transition active:scale-[0.98]",
      chosen
        ? "bg-foreground text-card border-transparent"
        : "bg-card border-border text-muted-foreground",
    );
  return (
    <nav
      aria-label={t("bookings.list.nav")}
      className="bg-card border-border flex shrink-0 gap-2 border-b px-2 py-2"
      data-top-menu
    >
      {BOOKINGS_TABS.map((t) => {
        const chosen = on === t.kind;
        return (
          <button
            key={t.kind}
            type="button"
            aria-current={chosen ? "page" : undefined}
            onClick={onPick ? () => onPick(t.kind) : undefined}
            disabled={!onPick}
            className={segment(chosen)}
          >
            <t.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2.25} aria-hidden />
            <span className="truncate">{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** The guest's visits, the read Tickets lists and Me's Tickets box reads
 *  for an open bill (MESITA-3885); one key, so either warms the other. */
export function useVisits() {
  const getSupabase = useLazyBrowserSupabase();
  return useCachedQuery("activity-visits", () => apiListVisits(getSupabase()), {
    ttl: TTL,
  });
}

/** /me/settings/refunds (MESITA-4402): the refund rows Tickets' Refunds tab
 *  listed, now a Settings page. */
export function RefundsPage() {
  const getSupabase = useLazyBrowserSupabase();
  const wallet = useCachedQuery<Wallet>(
    WALLET_CACHE_KEY,
    () => apiGetWallet(getSupabase()),
    { ttl: TTL },
  );
  // LIVE (MESITA-5803): a refund lands on an open list without a reload.
  useBalanceLive(wallet.reload, { purchases: true });
  useEffect(() => {
    if (wallet.error) reportError("me refunds wallet failed", wallet.error);
  }, [wallet.error]);
  // The rows are said with say(): asked again when the language switches.
  const sayLanguage = useSayLanguage();
  const rows = useMemo(
    () =>
      wallet.data
        ? walletRows(wallet.data).filter((r) => r.type === "refunds")
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sayLanguage re-says the rows
    [wallet.data, sayLanguage],
  );
  return (
    <MeScreen title="Refunds">
      <TicketList
        type="refunds"
        rows={rows}
        ready={!wallet.loading}
        failed={!!wallet.error}
        retry={() => wallet.reload()}
        note={null}
      />
    </MeScreen>
  );
}

/** /me/tickets and /me/tickets/<kind>: every transaction, one chip per kind. */
export function TicketsPage() {
  // THE TAB IS THE PATH (as Activity's chip was, MESITA-3811):
  // /me/tickets/<kind>, Visits by default. The kind page turns unknown names
  // away.
  const pathname = usePathname() ?? href("meTicketsVisits");
  const kind = ticketTabOf(pathname.split("/")[3]);
  // A tab tap rewrites the address in place: no navigation, so no loading
  // frame between tabs; Next keeps usePathname in step (MESITA-3811).
  const pick = (k: TicketTab) =>
    window.history.replaceState(
      null,
      "",
      ticketsHref(k),
    );
  // EDGE TO EDGE, THE STRIP FIXED (Pato, 2026-11-21, MESITA-4595: "when
  // scrolling, keep menu 4 options fixed … don't put margins nor broders on
  // tickets. just a line sepaaraitng each ticket"): no page padding; the
  // board pins its strip and runs its rows full width.
  return (
    <MeScreen title="Tickets" flush bare>
      <TicketsBoard kind={kind} onPick={pick} />
    </MeScreen>
  );
}

/** ONE PLACE'S TICKETS (MESITA-4279, Pato over the Loyalty Card page:
 *  "a scoped version of the notifications+tickets page but for that place";
 *  option A): Me › Tickets' pills and rows, read the same way, with every
 *  source filtered to `placeId` when one is given. The caller owns the
 *  chosen kind: Me › Tickets keeps it in the address, the card page in
 *  local state. `flush` runs the pills to MeScreen's edges. */
export function TicketsBoard({
  kind,
  onPick,
  placeId = null,
  flush = true,
  boxed = false,
  onChanged,
}: {
  kind: TicketTab;
  onPick: (k: TicketTab) => void;
  placeId?: string | null;
  flush?: boolean;
  /** The strip and its list in one white box, the inner list box flattened
   *  (MESITA-4353: the Loyalty Card page's bottom box). */
  boxed?: boolean;
  /** The host's own read again, after a Take back from a Gifts row. */
  onChanged?: () => void;
}) {
  const getSupabase = useLazyBrowserSupabase();

  // The keys Activity used, so CreditEntry's read stays shared.
  const wallet = useCachedQuery<Wallet>(
    WALLET_CACHE_KEY,
    () => apiGetWallet(getSupabase()),
    { ttl: TTL },
  );
  // LIVE (MESITA-5803): a credited voucher, a gift or a refund moves the
  // rows of an open list; the read is the server's, as on open.
  useBalanceLive(wallet.reload, { placeId, purchases: true });
  const visits = useVisits();
  useEffect(() => {
    if (visits.error) reportError("me tickets visits failed", visits.error);
    if (wallet.error) reportError("me tickets wallet failed", wallet.error);
  }, [visits.error, wallet.error]);

  // The place's slice of each read (MESITA-4279); everything when no place.
  const walletData = useMemo<Wallet | null>(() => {
    const w = wallet.data;
    if (!w || !placeId) return w ?? null;
    return {
      ...w,
      balances: w.balances.filter((b) => b.place_id === placeId),
      gifts: (w.gifts ?? []).filter((g) => g.place_id === placeId),
    };
  }, [wallet.data, placeId]);
  // OLDER VISITS, ON ASK (MESITA-4595): the read holds the newest 50; Load
  // more fetches the next 50 before the oldest one held. The pages belong
  // to the read they followed: a fresh read starts them over.
  const [older, setOlder] = useState<{
    base: typeof visits.data;
    visits: GuestVisit[];
    truncated: boolean;
  } | null>(null);
  const [fetchingOlder, setFetchingOlder] = useState(false);
  const olderPages = older && older.base === visits.data ? older : null;
  const allVisits = useMemo(
    () => (visits.data ? [...visits.data.visits, ...(olderPages?.visits ?? [])] : null),
    [visits.data, olderPages],
  );
  const moreVisits = olderPages ? olderPages.truncated : !!visits.data?.truncated;
  // While older visits are unread, nothing older than the oldest held shows,
  // so a fetched page never lands among rows already on screen.
  const visitCutoff =
    moreVisits && allVisits && allVisits.length > 0
      ? Math.min(...allVisits.map((v) => Date.parse(v.created_at)))
      : null;
  const fetchOlder = () => {
    const base = visits.data;
    if (!base || !allVisits || fetchingOlder || !moreVisits || visitCutoff === null) return;
    setFetchingOlder(true);
    void apiListVisits(getSupabase(), new Date(visitCutoff).toISOString())
      .then((r) =>
        setOlder({ base, visits: [...(olderPages?.visits ?? []), ...r.visits], truncated: r.truncated }),
      )
      .catch((e: unknown) => {
        reportError("me tickets older visits failed", e);
        // Never silent: the button stays, the guest is told to try again.
        toast.error(say("tickets.loadMoreFailed"));
      })
      .finally(() => setFetchingOlder(false));
  };
  const visitList = useMemo(
    () =>
      allVisits
        ? placeId
          ? allVisits.filter((v) => v.place.id === placeId)
          : allVisits
        : null,
    [allVisits, placeId],
  );

  // The rows are said with say(): asked again when the language switches.
  const sayLanguage = useSayLanguage();
  const byKind = useMemo(() => {
    const visitIds = new Set(
      (visitList ?? []).flatMap((v) => v.part_payment_ids),
    );
    const moneyRows = walletData ? walletRows(walletData) : null;
    const payments = moneyRows
      ? moneyRows.filter((r) => r.type === "visits")
      : [];
    const facts = new Map(
      payments.flatMap((r) =>
        r.paymentId && r.payFacts ? [[r.paymentId, r.payFacts] as const] : [],
      ),
    );
    const of = (k: TicketKind) =>
      moneyRows ? moneyRows.filter((r) => r.type === k) : null;
    return {
      // One meal, one ticket: a payment that paid a tab is written on its
      // Visit; every other payment is a ticket of its own beside them.
      visits: visitList
        ? [
            ...visitRows(visitList, facts),
            ...payments.filter(
              (r) =>
                !(r.paymentId && visitIds.has(r.paymentId)) &&
                (visitCutoff === null || !r.at || Date.parse(r.at) >= visitCutoff),
            ),
          ]
        : null,
      vouchers: of("vouchers"),
    } satisfies Record<Exclude<TicketTab, "gifts">, Row[] | null>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sayLanguage re-says the rows
  }, [visitList, walletData, visitCutoff, sayLanguage]);

  // PENDING TICKETS (MESITA-4623): bills waiting for the waiter, vouchers
  // still landing; their tab wears a dot. ON THE CARD PAGE, NO STRIP AND NO
  // VOUCHER DOT (Pato, 2026-11-22, MESITA-4650: "what is this??? with pending
  // bonuses is enough"): its Pending Bonuses box already says what is landing
  // and when. The yellow "N pending tickets" line above the tabs is gone.
  const pending: Partial<Record<TicketTab, number>> = {
    visits: (byKind.visits ?? []).filter((r) => r.pending).length,
    vouchers: boxed ? 0 : (byKind.vouchers ?? []).filter((r) => r.landing).length,
  };

  const walletReady = !wallet.loading;
  // Visits waits for the wallet too, so its payments never pop in late.
  const ready =
    kind === "visits"
      ? !visits.loading && walletReady
      : walletReady;
  const failed =
    kind === "visits"
      ? !!visits.error
      : !!wallet.error;
  const retry = () => {
    if (visits.error) visits.reload();
    if (wallet.error) wallet.reload();
  };

  // No "Showing your latest N" line any more (MESITA-4595): Load more.

  const note =
    kind === "visits" && !!wallet.error
      ? say("tickets.paymentsFailed")
      : null;

  // The one top menu (MESITA-4906). No counts, no intro.
  const edge = flush && !boxed;
  return (
    <div
      className={cn(
        "flex flex-col",
        boxed
          ? // The loading rows unboxed too, as the Loyalty Card's skeleton draws them (MESITA-5244).
            `${PANEL_CLASS} [&_[data-activity]]:rounded-none [&_[data-activity]]:border-0 [&_[aria-busy]]:rounded-none [&_[aria-busy]]:border-0`
          : edge
            ? // Full width, a hairline between tickets, no box (MESITA-4595).
              FLUSH_ROWS
            : "gap-4",
      )}
    >
      {boxed ? <div className="pt-3" /> : null}
      <TopMenu label="Kinds of ticket" tabs={TICKET_TABS} on={kind} onPick={onPick} sticky={edge} pending={pending} />
      {kind === "gifts" && ready && !failed && walletData ? (
        <GiftTickets gifts={walletData.gifts ?? []} showPlace={!placeId} onChanged={() => {
            wallet.reload();
            onChanged?.();
          }} />
      ) : (
        <TicketList
          key={kind}
          type={kind}
          rows={kind === "gifts" ? null : byKind[kind]}
          ready={ready}
          failed={failed}
          retry={retry}
          note={note}
          edge={edge}
          scoped={!!placeId}
          more={
            kind === "visits" && moreVisits
              ? { busy: fetchingOlder, fetch: fetchOlder }
              : null
          }
        />
      )}
    </div>
  );
}

function TicketList({
  type,
  rows,
  ready,
  failed,
  retry,
  note,
  edge = false,
  scoped = false,
  more = null,
  empty,
}: {
  type: ListType;
  rows: Row[] | null;
  ready: boolean;
  failed: boolean;
  retry: () => void;
  note: string | null;
  /** Full width under a pinned strip (Me › Tickets, MESITA-4595): the
   *  words and buttons keep the page's 20px, the rows run edge to edge. */
  edge?: boolean;
  /** One place's Loyalty Card (MESITA-5215): rows lead with what they are,
   *  not the place every row shares. */
  scoped?: boolean;
  /** Older rows the server still holds (Visits): Load more fetches them. */
  more?: { busy: boolean; fetch: () => void } | null;
  /** Words for an empty list other than the type's own (Reservations'
   *  halves, MESITA-3888/3889). */
  empty?: {
    title: string;
    action?: { label: string; href: string };
  };
}) {
  // TEN AT A TIME (Pato, 2026-11-21, MESITA-4595: "offer button to load
  // mroe … from 10 to 10 until complete"): the newest 10 past rows, then
  // Load more adds 10, fetching older visits when the held ones run out.
  const [limit, setLimit] = useState(PAGE);
  const t = useT();
  const Icon = ICON[type];
  // An edge list's words keep the page's 20px and fill the height, so the
  // empty state stays centred on a flush page (MESITA-4608).
  const pad = edge ? "flex min-h-0 flex-1 flex-col px-5 py-5" : "";
  // Edge or not, the bones carry no padding of their own: an edge list's
  // wrapper unboxes them (FLUSH_ROWS), a boxed one sits in the page margin.
  if (!ready) return <ActivityRowsSkeleton />;
  if (failed || !rows) {
    return (
      <div className={pad}>
      <EmptyState
        icon={Icon}
        // Bookings' words come from the catalogs (MESITA-5816), Tickets'
        // too (MESITA-5821).
        title={
          type === "reservations"
            ? t("bookings.list.loadFailed")
            : t(`tickets.loadFailed.${type}`)
        }
        description={
          type === "reservations"
            ? t("bookings.list.checkConnection")
            : t("pay.checkConnection")
        }
        action={{ label: "Try again", onClick: retry }}
      />
      </div>
    );
  }
  if (rows.length === 0 && !more) {
    return (
      <div className={pad}>
        {empty ? (
          <EmptyState icon={Icon} title={empty.title} action={empty.action} />
        ) : (
          <EmptyState
            icon={Icon}
            title={t(EMPTY[type].title)}
            action={EMPTY[type].action}
          />
        )}
      </div>
    );
  }
  const { upcoming, past } = ordered(rows);
  const group = (title: string | null, list: Row[], first: boolean) =>
    list.length ? (
      <section className={cn(!first && "mt-4")}>
        {/* A heading sits INSIDE the list's panel (MESITA-4071). */}
        <ActivityRows title={title ?? undefined}>
          {list.map((r) => (
            <ActivityRow
              key={r.key}
              t={
                type === "reservations"
                  ? r.key === upcoming[0]?.key
                    ? { ...r, label: "Next up" }
                    : r
                  : // A ticket ends its line with how long ago it happened
                    // (MESITA-4000), in place of the day heading it sat under.
                    scoped && r.kind
                    ? { ...r, when: r.at, scoped: true, title: SCOPED_TITLE[r.kind] }
                    : { ...r, when: r.at }
              }
            />
          ))}
        </ActivityRows>
      </section>
    ) : null;
  const lead = note ? (
    <p className={cn("text-muted-foreground mb-3 text-xs", edge && "mx-5 mt-3")}>{note}</p>
  ) : null;
  // Load more lives under the list, outside it (MESITA-4595).
  const canMore = (n: number) => n > limit || !!more;
  const loadMore = (n: number) =>
    canMore(n) ? (
      <div className={cn("mt-4 flex justify-center", edge && "mb-6 px-5")}>
        <button
          type="button"
          disabled={more?.busy}
          onClick={() => {
            setLimit((l) => l + PAGE);
            if (n < limit + PAGE && more) more.fetch();
          }}
          className="border-border bg-card text-foreground h-11 w-full rounded-xl border text-sm font-semibold disabled:opacity-60"
          data-tickets-load-more
        >
          {more?.busy ? "Loading…" : "Load more"}
        </button>
      </div>
    ) : null;

  // ONE FLAT LIST (MESITA-4000, Pato: "why the fuck you separate tickets
  // by dates … just a list"): no Upcoming/Past or day headings. Reservations
  // run upcoming soonest first, then past newest first, in one list.
  if (type === "reservations") {
    return (
      <div>
        {lead}
        {group(null, [...upcoming, ...past.slice(0, limit)], true)}
        {loadMore(past.length)}
      </div>
    );
  }

  // TICKETS: a bill still open leads under "Open now" with its button
  // (MESITA-3865); everything else is one list, newest first, each row
  // ending with how long ago it happened.
  return (
    <div>
      {lead}
      {group(t("tickets.openNow"), upcoming, true)}
      {group(null, past.slice(0, limit), upcoming.length === 0)}
      {loadMore(past.length)}
    </div>
  );
}

/** THE ONE TOP MENU (Pato, 2026-11-24, MESITA-4906: "same idea of a top menu,
 *  but different style"): Reservations' halves and Tickets' kinds, a grey rounded
 *  bar of equal tabs, the chosen one black. An ink underline on one and a blue
 *  one on the other before. `on` null is the loading frame: words in place,
 *  none chosen. */
function TopMenu<K extends string>({
  label,
  tabs,
  on,
  onPick,
  sticky = false,
  pending = {},
}: {
  label: string;
  tabs: ReadonlyArray<{ kind: K; label: string; icon?: LucideIcon }>;
  on: K | null;
  onPick?: (k: K) => void;
  /** Pinned to the scroller's top while the list scrolls (MESITA-4595). */
  sticky?: boolean;
  /** Pending tickets per tab: a dot on the word (MESITA-4623). */
  pending?: Partial<Record<K, number>>;
}) {
  return (
    <nav
      aria-label={label}
      className={cn("bg-card border-border shrink-0 border-b px-3 pb-3", sticky && "sticky top-0 z-10")}
      data-top-menu
    >
      <div className="bg-muted grid auto-cols-fr grid-flow-col gap-1 rounded-2xl p-1">
        {tabs.map((t) => {
          const chosen = on === t.kind;
          return (
            <button
              key={t.kind}
              type="button"
              aria-current={chosen ? "page" : undefined}
              onClick={onPick ? () => onPick(t.kind) : undefined}
              disabled={!onPick}
              className={cn(
                "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 text-base font-semibold whitespace-nowrap transition max-[359px]:text-sm",
                chosen ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.icon ? <t.icon className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden /> : null}
              {t.label}
              {pending[t.kind] ? (
                <>
                  {/* The dot is drawn; the word is what a screen reader
                      hears, inside the button's name (an aria-label on a
                      role-less span is skipped). */}
                  <span
                    className={cn("h-2 w-2 shrink-0 rounded-full", t.kind === "vouchers" ? "bg-blue-500" : "bg-amber-400")}
                    aria-hidden
                    data-tab-pending
                  />
                  <span className="sr-only">pending</span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ─── The loading frames (MESITA-2701) ──────────────────────────────────────

/** A list page's frame while its read is out: the title in place, the
 *  list in bones; Reservations and Tickets also draw their tab strip, its
 *  words in place and no tab chosen (MESITA-3893). */
export function MeListSkeleton({
  title,
  tabs,
}: {
  title: string;
  tabs?: "reservations" | "tickets";
}) {
  return (
    // Tickets (MESITA-4595) and Reservations (MESITA-4608) draw edge to
    // edge, their frames too: rows full width, a hairline between them.
    <MeScreen
      title={title}
      flush={!!tabs}
      bare={!!tabs}
      header={tabs === "reservations" ? <BookingsHeader /> : undefined}
      noBack={tabs === "reservations"}
    >
      <div className={cn("flex flex-col", tabs ? FLUSH_ROWS : "gap-4")}>
        {tabs === "tickets" ? (
          <TopMenu label="Kinds of ticket" tabs={TICKET_TABS} on={null} />
        ) : tabs ? (
          <BookingsBar on={null} />
        ) : null}
        <ActivityRowsSkeleton />
        <p role="status" className="sr-only">
          Loading {title.toLowerCase()}
        </p>
      </div>
    </MeScreen>
  );
}
