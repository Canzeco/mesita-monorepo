"use client";

// The Business app's frame (MESITA-3103; menu Pato, 2026-11-02, MESITA-3136;
// the phone's dark menu since MESITA-6555, mirroring MESITA-6536):
//
//   Mesita    — on top: the word, as the consumer app draws it (MESITA-3153)
//   ┌ <photo> <place>      — the place card, one step lighter than the menu:
//   │         <role>         a 52px photo, the name on up to two lines, the
//   │ [⇄ Change] [+ Add a place]  role; Change opens /places, Add a place
//   └                        /add (MESITA-6273), never greyed
//   MONITOR (MESITA-4528; was Operations)
//     Customers · Views · Visits · Vouchers · Bids · Gifts · Payouts
//     (Bids only with the `bids` flag, MESITA-6544, with a green "N live" box)
//   MANAGE (MESITA-4528; Capabilities folded in)
//     Profile · Premier · Payments · General   General: Reservations, Money,
//     Payments shows the onboarding steps      Settings, Admin (staff), All
//     until the place is onboarded (MESITA-6353)
//   …
//   [Account] [Mesita Guest] — at the foot, two 64px tiles: Account (outlined)
//            to /account (email, sign-out live there), and the white Mesita
//            app tile to the guest app (MESITA-6330), in the same tab
//
// The menu is dark grey (#18181b, MESITA-6691; plum MESITA-6661; wine MESITA-6651; hot pink MESITA-6644; it was
// near-black, MESITA-6555, reversing MESITA-3297's staff-only dark rail and
// MESITA-3148's "no colour"): small-caps soft-white labels over Monitor and
// Manage, white rows, the open page a white-20% pill, and the Mesita Guest
// tile white with dark words. There is no tab row
// on the page: the menu is the only navigation ("don't make the horizontal
// menu, it's redundant"); Preview is a button on Profile.
//
// The current place is the one in the URL, else the last place you opened
// this visit, else the first you run. The menu is never empty (Pato,
// MESITA-3137, reversing MESITA-3126): with no place at all both groups still
// show, every row greyed until you choose one. Its name comes from the place
// layout (`ShellPlaceName`), so
// staff see the real name of any place they open. From lg the side menu is
// the only menu (MESITA-3119: no tab row beside it).
//
// Below lg (MESITA-6327, Pato 2026-12-07, reversing MESITA-6321's bottom
// bar: managers work on their phone): a top bar of the menu button, the open
// page's name and the place's photo; the button slides this same side menu in
// from the left over the page, behind a dim scrim. A row, the scrim or Esc
// closes it, and so does any navigation. No icon strip: the page has the
// whole width. The button wears a row's dot, so its news still shows.
//
// Over the page column, on every page: the phone app's bar (AppBar,
// MESITA-6641), a line and "Get the app" to mesita.ai/app.
//
// Hiding a row is never the gate: every place door asks the server
// (business-* → place-access) and a stranger gets 404.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Icon } from "@phosphor-icons/react";
import {
  ArrowsLeftRightIcon,
  ListIcon,
  PlusIcon,
  StorefrontIcon,
  UserCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { PLACE_TAB_META } from "./place-tab-meta";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { AppBar } from "./AppBar";
import { PlaceTabFlagsProvider } from "@/lib/place-tab";
import {
  ACCOUNT,
  ADD_PLACE,
  PLACES,
  placeIdFromPathname,
  placeTabFromPathname,
  placeTabHref,
  type PlaceTab,
} from "@/lib/routes";
import { creditDecisionDot, needsStripeConnect, useTrustedShellPlace } from "@/lib/shell-place";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { BIDS_BADGE_POLL_MS } from "@/lib/bids";
import { useLiveBids } from "@/lib/use-live-bids";
import { cn } from "@/lib/utils";

/** The side menu's id, for the phone menu button's aria-controls. */
const MENU_ID = "business-menu";

/** The guest app, the one web-landing calls CONSUMER_URL (MESITA-6330). */
const CONSUMER_URL = "https://mesita.ai";

export type ShellPlace = {
  id: string;
  name: string | null;
  photo: string | null;
  role: "owner" | "editor" | null;
  /** MESITA-5865: the place's Manage gate as business-identity-get answered
   *  it (placeOnboarded), so the menu is right from the first frame. */
  onboarded?: boolean;
};

/** `href` null: there is no place yet, so the row is drawn greyed, not a link. */
type Row = { key: string; label: string; icon: Icon; href: string | null; active: boolean; dot?: string; badge?: string };

/** The Places row: the current place, or plain Places without one. */
type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

type PlaceMenu = { monitor: Row[]; manage: Row[] };

/** The pages General gathers (MESITA-4528): its row lights on any of them. */
const UNDER_GENERAL: readonly PlaceTab[] = ["general", "reservations", "settings", "all"];

function menu(
  pathname: string,
  placeId: string | null,
  place: { name: string | null; photo: string | null; role: ShellPlace["role"] } | null,
  isSuperAdmin: boolean,
  connectStripe: boolean,
  /** MESITA-5737: the unread credit line decision's words, or null. */
  creditDot: string | null = null,
  /** MESITA-6544: the `bids` flag, and how many bids are live here now. */
  bids: { on: boolean; live: number } = { on: false, live: 0 },
): { account: Row; switcher: Switcher; add: Row; place: PlaceMenu } {
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const account: Row = { key: "account", label: "Account", icon: UserCircleIcon, href: ACCOUNT, active: pathname === ACCOUNT };
  const role = place?.role === "owner" ? "Owner" : place?.role === "editor" ? "Editor" : isSuperAdmin ? "Mesita staff" : null;
  const switcher: Switcher = {
    href: PLACES,
    active: pathname === PLACES || pathname.startsWith("/claim/"),
    name: placeId ? place?.name || "Place" : "Choose a place",
    photo: placeId ? (place?.photo ?? null) : null,
    role: placeId ? role : null,
    hasPlace: !!placeId,
  };
  // Add a place (MESITA-6273): its own row under the switcher, never greyed.
  const add: Row = { key: "add", label: "Add a place", icon: PlusIcon, href: ADD_PLACE, active: pathname === ADD_PLACE };
  const tab = (key: PlaceTab): Row => {
    const { label, icon } = PLACE_TAB_META[key];
    const href = placeId ? placeTabHref(placeId, key) : null;
    return { key, label, icon, href, active: href ? under(href) : false };
  };
  return {
    account,
    switcher,
    add,
    place: {
      // Pato, MESITA-4528: "Not operations anymore. it must be called Monitor".
      // Plain linked lists (MESITA-4538); Pato, MESITA-4555: "Views, Visits,
      // Vouchers, Gifts, Payments, Customers … you don't need credits".
      // Payments is the /money page. Customers first, Payouts its own page
      // (MESITA-4679).
      // MESITA-4698 (Pato: "Don't build payments since we don't have payments
      // anymore ... payments only exist in vouchers"): no Payments row; Visits
      // holds each bill and its cashback.
      // MESITA-4732 (Pato, 2026-11-23): every row always shows; a page whose
      // capability is off says so and links to its box on Offers. No Stories
      // since MESITA-4766.
      // MESITA-5411 (Pato, reversing MESITA-5402: "customers at the top, over
      // views"; "Profile, Premier, Offers, General, Admin in that order";
      // Credit after Offers since MESITA-5460).
      // Bids after Vouchers (MESITA-6544), only with its flag on; a green
      // "N live" box while guests' bids wait for an Accept.
      monitor: [
        tab("customers"),
        tab("views"),
        tab("visits"),
        tab("vouchers"),
        ...(bids.on ? [{ ...tab("bids"), ...(bids.live > 0 ? { badge: `${bids.live} live` } : {}) }] : []),
        tab("gifts"),
        tab("payouts"),
      ],
      manage: [
        // Reviews lives inside Profile (MESITA-3393).
        tab("profile"),
        tab("premier"),
        // Payments, one row whether or not the place is onboarded: the
        // page itself shows the steps until it is (MESITA-6353; the Onboard
        // row is gone). One quiet dot until the place's Stripe account can
        // charge (MESITA-3384), or while Mesita's decision on a credit line
        // request is unread (MESITA-5737).
        { ...tab("payments"), ...(creditDot ? { dot: creditDot } : connectStripe ? { dot: "Connect Stripe" } : {}) },
        {
          ...tab("general"),
          active: !!placeId && UNDER_GENERAL.some((k) => under(placeTabHref(placeId, k))),
        },
        // Its own page under General, Mesita staff only (MESITA-4534, Pato:
        // "admin must be its own page"); the page 404s for anyone else.
        ...(isSuperAdmin ? [tab("admin")] : []),
      ],
    },
  };
}

/** The place card (MESITA-6555, the phone's from MESITA-6536): one step
 *  lighter than the menu (the phone's meHeroAvatar #2a2a2a), the current
 *  place by a 52px photo, its name and your role; under it two pills,
 *  Change (/places) and Add a place (/add, MESITA-6273). */
const PILL =
  "flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-semibold text-foreground transition-colors";

function PlaceCard({ s, add }: { s: Switcher; add: Row }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-(--rail-card) p-3.5">
      <Link
        href={s.href}
        title={s.hasPlace ? `${s.name}: switch place` : "Places"}
        aria-label={s.hasPlace ? `${s.name}, switch place` : "Places"}
        aria-current={s.active ? "page" : undefined}
        className="flex items-center gap-3 rounded-xl"
      >
        {s.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.photo} alt="" className="size-13 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="bg-muted text-foreground flex size-13 shrink-0 items-center justify-center rounded-xl">
            <StorefrontIcon size={24} aria-hidden />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 text-base leading-tight font-semibold text-foreground">{s.name}</span>
          <span className="text-muted-foreground truncate text-xs">{s.role ?? "Places"}</span>
        </span>
      </Link>
      <div className="flex gap-2">
        <Link href={PLACES} className={cn(PILL, "bg-muted hover:bg-foreground/25")}>
          <ArrowsLeftRightIcon size={16} className="shrink-0" aria-hidden />
          <span className="truncate">Change</span>
        </Link>
        <Link
          href={add.href ?? ADD_PLACE}
          aria-current={add.active ? "page" : undefined}
          className={cn(PILL, add.active ? "bg-foreground/25" : "bg-muted hover:bg-foreground/25")}
        >
          <PlusIcon size={16} weight={add.active ? "bold" : "regular"} className="shrink-0" aria-hidden />
          <span className="truncate">{add.label}</span>
        </Link>
      </div>
    </div>
  );
}

/** A group's title, Monitor and Manage: small caps in soft white (the
 *  phone's groupWord), drawn as the eyebrow role (docs/design/console-kits.md,
 *  docs/brand/type-and-voice.md). */
function GroupLabel({ label }: { label: string }) {
  return <p className="type-eyebrow text-muted-foreground flex h-7 items-center px-3">{label}</p>;
}

/** A labelled group of rows. */
function Group({ label, rows }: { label: string; rows: Row[] }) {
  return (
    <div role="group" aria-label={label} className="mt-5 flex flex-col gap-0.5">
      <GroupLabel label={label} />
      {rows.map((r) => <RailRow key={r.key} row={r} />)}
    </div>
  );
}

/** Every menu row is one size (Pato, MESITA-3153: "standardized on
 *  sizes"): 40px tall, the same inset as the labels and the switcher, a
 *  20px icon slot. */
const ROW = "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors";

function RailRow({ row }: { row: Row }) {
  const RowIcon = row.icon;
  const inner = (
    <>
      <span className="flex w-5 shrink-0 justify-center">
        {/* Solid on the open page (Pato, MESITA-3235). */}
        <RowIcon size={20} weight={row.active ? "fill" : "regular"} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">{row.label}</span>
      {row.badge ? <StatusBox label={row.badge} color="green" /> : null}
      {row.dot ? <span className="bg-muted-foreground size-1.5 shrink-0 rounded-full" aria-hidden /> : null}
    </>
  );
  if (!row.href) {
    return (
      <span
        aria-disabled
        title={`${row.label}: choose a place first`}
        className={cn(ROW, "text-foreground cursor-default opacity-40")}
      >
        {inner}
      </span>
    );
  }
  return (
    <Link
      href={row.href}
      // No browser tooltip that only repeats the row's own label
      // (MESITA-6302): only a dot's news earns one.
      title={row.dot ? `${row.label}: ${row.dot}` : undefined}
      aria-label={row.dot ? `${row.label}: ${row.dot}` : row.badge ? `${row.label}: ${row.badge}` : row.label}
      aria-current={row.active ? "page" : undefined}
      className={cn(
        ROW,
        row.active ? "bg-muted text-foreground font-semibold" : "text-foreground hover:bg-muted/60",
      )}
    >
      {inner}
    </Link>
  );
}

/** Below lg (MESITA-6327): the menu button, the open page's name, and the
 *  current place's photo, which opens /places to switch place. */
function PhoneTop({
  title,
  s,
  open,
  dot,
  onOpen,
  button,
}: {
  title: string;
  s: Switcher;
  open: boolean;
  /** A row's news (Connect Stripe, a credit decision), or null. */
  dot: string | null;
  onOpen: () => void;
  button: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <header className="border-border bg-card sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-13 items-center gap-1 pr-4 pl-1">
        <button
          ref={button}
          type="button"
          onClick={onOpen}
          aria-expanded={open}
          aria-controls={MENU_ID}
          aria-label={dot ? `Open menu: ${dot}` : "Open menu"}
          className="text-foreground hover:bg-muted relative flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:-outline-offset-2"
        >
          <ListIcon size={24} aria-hidden />
          {dot ? <span className="bg-muted-foreground/60 absolute top-2.5 right-2 size-1.5 rounded-full" aria-hidden /> : null}
        </button>
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{title}</span>
        <Link
          href={s.href}
          aria-label={s.hasPlace ? `${s.name}, switch place` : "Places"}
          className="shrink-0 rounded-md focus-visible:outline-offset-2"
        >
          {s.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.photo} alt="" className="size-7 rounded-md object-cover" />
          ) : (
            <span className="bg-muted text-muted-foreground flex size-7 items-center justify-center rounded-md">
              <StorefrontIcon size={18} aria-hidden />
            </span>
          )}
        </Link>
      </div>
    </header>
  );
}

export function BusinessShell({
  places,
  isSuperAdmin,
  onboard = false,
  bids = false,
  children,
}: {
  places: ShellPlace[];
  isSuperAdmin: boolean;
  /** The `genesis_onboard` flag, as the server answered (MESITA-5597). */
  onboard?: boolean;
  /** The `bids` flag, as the server answered (MESITA-6544). */
  bids?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const flags = useMemo(() => ({ onboard, bids }), [onboard, bids]);
  // A remembered pick (MESITA-3152) counts only while you still run it, or,
  // for Mesita staff, who open any place, once the server confirms it still
  // opens (MESITA-3590: after a Reset it named a deleted place).
  const named = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.id));
  // The URL's place, else the last one opened this visit, else the first you run.
  const placeId = placeIdFromPathname(pathname) ?? named?.id ?? places[0]?.id ?? null;
  const mine = places.find((p) => p.id === placeId) ?? null;
  const shown = named?.id === placeId ? named : null;
  const current = mine || shown ? { name: shown?.name ?? mine?.name ?? null, photo: shown?.photo ?? mine?.photo ?? null, role: mine?.role ?? null } : null;
  // The Bids row's "N live" (MESITA-6544): the light read every 30 s, only
  // with the flag on, a place chosen and the tab visible. Not on the Bids
  // page itself, which reads every 5 s already (the badge keeps its last
  // count there and reads again as you leave).
  const onBidsPage = placeTabFromPathname(pathname, flags) === "bids";
  const liveBids = useLiveBids({ placeId, enabled: bids && !onBidsPage, intervalMs: BIDS_BADGE_POLL_MS });
  const { account, switcher, add, place } = menu(
    pathname,
    placeId,
    current,
    isSuperAdmin,
    needsStripeConnect(placeId),
    creditDecisionDot(placeId),
    { on: bids, live: liveBids.off ? 0 : (liveBids.data?.live.length ?? 0) },
  );

  // Below lg (MESITA-6327): the menu is open on the page it was opened on, so
  // any navigation (a row, Back) closes it with no effect to run.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => setOpenOn(null);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      // Focus moves in: to the open page's row, else the menu itself.
      (drawer.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? drawer.current)?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpenOn(null);
      };
      // From lg the rail is always there: a widened window drops the drawer.
      const wide = window.matchMedia("(min-width: 64rem)");
      const onWide = () => {
        if (wide.matches) setOpenOn(null);
      };
      const root = document.documentElement;
      const overflow = root.style.overflow;
      root.style.overflow = "hidden";
      document.addEventListener("keydown", onKey);
      wide.addEventListener("change", onWide);
      return () => {
        root.style.overflow = overflow;
        document.removeEventListener("keydown", onKey);
        wide.removeEventListener("change", onWide);
      };
    }
    // Focus returns to the button once it closes, never on the first frame.
    if (wasOpen.current) {
      wasOpen.current = false;
      button.current?.focus();
    }
  }, [open]);

  // The top bar's title: the open page's name. General's pages read their own
  // name; a page with no row (Card payments, Reviews) its URL's, else the place.
  const tab = placeTabFromPathname(pathname, flags);
  const title =
    switcher.active || add.active
      ? "Places"
      : account.active
        ? "Account"
        : tab
          ? PLACE_TAB_META[tab].label
          : placeId && pathname.startsWith(`${PLACES}/`)
            ? switcher.name
            : "Mesita";
  const dot = [...place.manage, ...place.monitor].find((r) => r.dot)?.dot ?? null;

  return (
    <div className="min-h-dvh">
      {/* Near-black for everyone (MESITA-6555, the phone's menu from
          MESITA-6536, reversing MESITA-3297's staff-only dark rail).
          `.business-rail` swaps the tokens inside the menu only. 288px at
          every width, the phone's MENU_WIDTH, so the place card's two pills
          fit their words. From lg the fixed rail; below lg the same menu as a drawer that slides in from
          the left (MESITA-6327), out of sight and out of the Tab order when
          closed. */}
      <aside
        id={MENU_ID}
        ref={drawer}
        tabIndex={-1}
        aria-label="Menu"
        // A tap on any link (a row, the word) closes the drawer, even one to
        // the page already open.
        onClick={(e) => {
          if ((e.target as Element).closest("a")) close();
        }}
        className={cn(
          "business-rail bg-card text-foreground fixed inset-y-0 left-0 z-50 flex w-72 flex-col px-3 pt-[calc(1.25rem_+_env(safe-area-inset-top))] pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] outline-none",
          "transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none",
          "lg:visible lg:z-30 lg:translate-x-0 lg:pt-5 lg:pb-3 lg:shadow-none lg:transition-none",
          open ? "translate-x-0 shadow-xl" : "invisible -translate-x-full",
        )}
      >
        {/* The name on top (Pato, MESITA-3153, reversing MESITA-3151: "just
            say Mesita like in the consumer app"): the word "Mesita" in
            Outfit, as the consumer app's header draws it, with the generated
            Beta tag beside it (MESITA-5741). */}
        <Link href={PLACES} title="Mesita Beta" className="mb-5 flex h-10 shrink-0 items-center px-3">
          {/* The written word: the brand's wordmark family and tracking
              (--font-wordmark, --type-tracking-wordmark), loaded once by the
              root layout. */}
          <span className="font-wordmark text-foreground text-2xl leading-none font-bold tracking-(--type-tracking-wordmark) whitespace-nowrap select-none">
            Mesita
            <MesitaBetaTag />
          </span>
        </Link>
        <nav aria-label="Business" className="flex min-h-0 flex-1 flex-col">
          {/* Only the groups scroll, so a short window still reaches every row
              and the foot tiles stay put (MESITA-3263). `-mx-1 px-1` keeps focus
              outlines and the place card's border from clipping at the edge. */}
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 py-0.5">
            {/* The place card carries no visible label, as on the phone. */}
            <div role="group" aria-label="Place">
              <PlaceCard s={switcher} add={add} />
            </div>
            <Group label="Monitor" rows={place.monitor} />
            <Group label="Manage" rows={place.manage} />
          </div>
          {/* The foot (MESITA-6555, the phone's): two 64px tiles, icon on top
              and the word below. Account (MESITA-3136), outlined; the Mesita
              app (MESITA-6330), the menu's one colour, to the guest app in
              the same tab since it is a switch. */}
          <div className="mt-2 flex shrink-0 gap-2">
            <Link
              href={account.href ?? ACCOUNT}
              aria-current={account.active ? "page" : undefined}
              className={cn(
                "flex h-16 min-w-0 flex-1 flex-col justify-between border-border text-foreground rounded-xl border px-3 py-2.5 text-sm transition-colors",
                account.active ? "bg-muted font-semibold" : "hover:bg-muted",
              )}
            >
              <UserCircleIcon size={20} weight={account.active ? "fill" : "regular"} aria-hidden />
              <span className="truncate">{account.label}</span>
            </Link>
            <a
              href={CONSUMER_URL}
              aria-label="Switch to Mesita Guest"
              className="flex h-16 min-w-0 flex-1 flex-col justify-between rounded-xl bg-(--rail-mesita) px-3 py-2.5 text-sm font-bold text-(--rail-mesita-foreground) transition-colors hover:bg-(--rail-mesita-hover)"
            >
              <ArrowsLeftRightIcon size={20} aria-hidden />
              <span className="truncate">Mesita Guest</span>
            </a>
          </div>
        </nav>
      </aside>

      {/* The scrim: a tap on it closes the drawer. */}
      <div
        aria-hidden
        onClick={close}
        className={cn(
          "fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 motion-reduce:transition-none lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      {/* While the drawer is open, the page behind it takes no focus. */}
      <div inert={open}>
        {/* The phone app's bar (MESITA-6641): on top of the page column,
            beside the rail from lg and above the phone's top bar below it.
            It stays put while the page scrolls under it (MESITA-6722, Pato:
            "must not be scrollable"); the phone's top bar rides with it. */}
        <div className="sticky top-0 z-30">
          <div className="pt-[env(safe-area-inset-top)] lg:pt-0 lg:pl-72">
            <AppBar />
          </div>
          <PhoneTop title={title} s={switcher} open={open} dot={dot} onOpen={() => setOpenOn(pathname)} button={button} />
        </div>
        <div className="lg:pl-72">
          {/* The pages read the open tab with the server's flags (MESITA-5661). */}
          <main className="mx-auto w-full px-4 pt-5 pb-10 sm:px-6 sm:pt-8 lg:px-8">
            <PlaceTabFlagsProvider value={flags}>{children}</PlaceTabFlagsProvider>
          </main>
        </div>
      </div>
    </div>
  );
}
