"use client";

// The Business app's frame (MESITA-3103; menu Pato, 2026-11-02, MESITA-3136;
// the phone's dark menu, MESITA-6555, mirroring MESITA-6536):
//
//   Mesita    — on top: the word, as the consumer app draws it (MESITA-3153),
//            with no Beta tag (Pato's canvas, 2026-12-19, MESITA-7465)
//   <photo> <place> ›
//          — a capsule (Pato, 2026-12-20, MESITA-7500: "do it like expo";
//            one box at the foot before, MESITA-7498). It drops no list: it
//            opens Places, where you choose ("i don't want dropmenu there,
//            just open page"). No organization row since MESITA-7554.
//   Activity — one row and one page (Pato, 2026-12-16, MESITA-7147: six rows
//            overwhelm); its sub-pages are the bar in its header (SubPageBar).
//            It wears how many bids are live, and opens on them while any is
//            (Bids had its own first row until MESITA-7738)
//   Profile · Prepaid · (Loyalty, with Rewards on) · Business · Card · Admin — the same list, no title over them
//            (Pato, 2026-12-16, MESITA-7177), flat under the capsules: no
//            indent and no line (Pato, 2026-12-18, MESITA-7453)
//     Payments shows the onboarding steps until the place is onboarded
//     (MESITA-6353) and wears a white "Activate" pill until then.
//     Admin: Mesita super-admins only.
//   …
//   Account — at the foot (MESITA-7535), the same box as the place, one row:
//            your photo or initials, your name, a chevron (Pato, 2026-12-19,
//            MESITA-7466: "i fucking hate more button"; 2026-12-22,
//            MESITA-7671: "leave only the account"). /account holds the rest.
//
// One set of sizes (RailRow, Selectors): rows and boxes 48px with 17px words,
// 22px icons in a 24px column, 12px side padding, 16px between the place, the
// rows and the account; the bar 280px wide and dark, the design system's ink
// (Pato, 2026-12-20, MESITA-7500: "dark sidebar"; MESITA-7559; MESITA-7671).
//
// The menu was ink (#141414, MESITA-6781; dark grey MESITA-6691; plum MESITA-6661; wine MESITA-6651; hot pink MESITA-6644; it was
// near-black, MESITA-6555, reversing MESITA-3297's staff-only dark rail and
// MESITA-3148's "no colour"): white rows, the open page a white-20% pill. Profile's sections and
// Activity's sub-pages are pills on the page, never menu rows; Preview is a
// button on Profile.
//
// The current place is the one in the URL, else the last place you opened
// this visit, else the first you run. With no place, a new account reads one
// line where the pages will be (MESITA-7465); Mesita staff still see every
// row, greyed until they choose one (MESITA-3137). Its name comes from the place
// layout (`ShellPlaceName`), so
// staff see the real name of any place they open. From lg the side menu is
// the only menu (MESITA-3119: no tab row beside it).
//
// Below lg (MESITA-6327, Pato 2026-12-07, reversing MESITA-6321's bottom
// bar: managers work on their phone): a top bar of the menu button, the open
// place's name and photo (the page says its own name, MESITA-6781); the button slides this same side menu in
// from the left over the page, behind a dim scrim. A row, the scrim or Esc
// closes it, and so does any navigation. No icon strip: the page has the
// whole width. The button wears a row's dot, so its news still shows.
//
// Over the page column, on every page: the phone app's pink banner (AppBar,
// MESITA-7642): Mesita Business's store buttons, when a store is live. No close.
//
// Hiding a row is never the gate: every place door asks the server
// (business-* → place-access) and a stranger gets 404.

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ACTIVITY_META, PLACE_TAB_META, PREPAID_META } from "./place-tab-meta";
import { AppBar } from "./AppBar";
import { PhoneTop } from "./PhoneTop";
import { RailRow } from "./RailRow";
import { AccountSelector, PlaceSelector } from "./Selectors";
import { MENU_ID, type Row, type ShellPerson, type ShellPlace, type Switcher } from "./shell-menu";
import { useMenuDrawer } from "./use-menu-drawer";
import { initialsOf } from "@/lib/initials";
import { PlaceTabFlagsProvider } from "@/lib/place-tab";
import {
  ACCOUNT,
  ADD_PLACE,
  CAPABILITY_DEFAULTS,
  BUSINESS_TABS,
  MONITOR_TABS,
  PLACES,
  PREPAID_VIEWS,
  capabilitiesAt,
  commerceHref,
  prepaidHref,
  placeIdFromPathname,
  placeTabFromPathname,
  placeTabHref,
  tabOn,
  type Capabilities,
  type PlaceTab,
} from "@/lib/routes";
import { creditDecisionDot, needsStripeConnect, usePaymentsLocked, useTrustedShellPlace } from "@/lib/shell-place";
import { BIDS_BADGE_POLL_MS } from "@/lib/bids";
import { roleLabel } from "@/lib/roles";
import { useLiveBids } from "@/lib/use-live-bids";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

function menu(
  pathname: string,
  placeId: string | null,
  place: { name: string | null; photo: string | null; role: ShellPlace["role"] } | null,
  isSuperAdmin: boolean,
  connectStripe: boolean,
  /** MESITA-5737: the unread balance limit decision's words, or null. */
  creditDot: string | null = null,
  /** MESITA-6544: how many bids are live here now; 0 with bids off. */
  live = 0,
  /** Payments were never turned on here: Payments wears a white "Activate" pill
   *  (MESITA-6729). */
  locked = false,
  /** MESITA-7700: Premier and Payments have no row while their capability is
   *  off (Bids goes with its flag, which reads off without Payments). */
  capabilities: Capabilities = CAPABILITY_DEFAULTS,
): { switcher: Switcher; rows: Row[] } {
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const role = roleLabel(place?.role) ?? (isSuperAdmin ? word("tabs.label.mesitaStaff") : null);
  const switcher: Switcher = {
    // With no place: Mesita staff choose one on Places; anyone else adds
    // their first (MESITA-7465).
    href: placeId || isSuperAdmin ? PLACES : ADD_PLACE,
    active: pathname === PLACES || pathname === ADD_PLACE || pathname.startsWith("/claim/"),
    name: placeId ? place?.name || word("common.label.place") : isSuperAdmin ? word("tabs.label.chooseAPlace") : word("tabs.label.addFirstPlace"),
    photo: placeId ? (place?.photo ?? null) : null,
    role: placeId ? role : null,
    hasPlace: !!placeId,
  };
  const tab = (key: PlaceTab): Row => {
    const { label, icon } = PLACE_TAB_META[key];
    const href = placeId ? placeTabHref(placeId, key) : null;
    return { key, label, icon, href, active: href ? under(href) : false };
  };
  const lit = (key: PlaceTab, also: readonly PlaceTab[]): Row => ({
    ...tab(key),
    active: !!placeId && also.some((k) => under(placeTabHref(placeId, k))),
  });
  // Every row of a place page goes through its capability (MESITA-7723): none
  // reads a switch itself, so a row cannot forget it.
  const row = (key: PlaceTab, extra: Partial<Row> = {}): Row[] => (tabOn(key, capabilities) ? [{ ...tab(key), ...extra }] : []);
  // MESITA-8091: what the place sells ahead is Prepaid's, a row of its own at
  // Payments' `manage` and `google` addresses: Prepaid is lit there, Business
  // is not, and Business opens on Account.
  const paymentsOn = tabOn("payments", capabilities);
  const onPrepaid = paymentsOn && !!placeId && PREPAID_VIEWS.some((v) => under(commerceHref(placeId, v)));
  const business = (extra: Partial<Row>): Row[] => {
    const first = BUSINESS_TABS.find((k) => tabOn(k, capabilities));
    if (!first) return [];
    const row = { ...lit(first, BUSINESS_TABS), ...PLACE_TAB_META.payments, key: "payments" as const, ...extra };
    return [{ ...row, href: first === "payments" && placeId ? commerceHref(placeId, "setup") : row.href, active: row.active && !onPrepaid }];
  };
  return {
    switcher,
    // One list, no titles (Pato, 2026-12-16, MESITA-7177: "don't separate
    // sections in sidebar menu, all in the same list"). Activity is one row
    // (MESITA-7147, the phone's twin), lit on all of its sub-pages. Every page
    // shows even when its capability is off (MESITA-4732). Reviews lives inside
    // Profile (MESITA-3393).
    rows: [
      // Activity opens on its first tab, Customers, open from day one; while a
      // bid is live, on Bids, since a bid lives minutes (MESITA-7738). The row
      // never wears a padlock (Pato, 2026-12-21, MESITA-7635).
      { ...lit(live ? "past-bids" : "customers", MONITOR_TABS), key: "activity", ...ACTIVITY_META, live },
      ...row("profile"),
      // THE ORDER (Pato, 2026-12-27, MESITA-8091): Activity · Profile ·
      // Prepaid · Business · Card, and Loyalty after Prepaid where Rewards
      // is on. The keys keep their old names (`rewards` reads Loyalty,
      // `payments` Business).
      // Prepaid: what guests can buy ahead, while Payments is on.
      ...(paymentsOn ? [{ key: "prepaid", ...PREPAID_META, href: placeId ? prepaidHref(placeId) : null, active: onPrepaid }] : []),
      // Loyalty, the guests' visits card (MESITA-7708): a page of its own,
      // hidden with the Rewards capability like any other.
      ...row("rewards"),
      // Business, one row (MESITA-8037): Payments' pages, Premier and
      // Settings, lit on all of them. It opens Payments, or the first of the
      // three whose capability is on. A credit decision's dot (MESITA-5737),
      // else the white "Activate" pill while onboarding is unfinished
      // (MESITA-6729), else Connect Stripe's dot (MESITA-3384).
      ...business(tabOn("payments", capabilities) ? (creditDot ? { dot: creditDot } : locked ? { badge: word("tabs.label.activate") } : connectStripe ? { dot: word("tabs.label.connectStripe") } : {}) : {}),
      // Card (MESITA-7758): its page says it is not available yet.
      ...row("card"),
      // Mesita staff only (MESITA-4534); the page 404s for anyone else.
      ...(isSuperAdmin ? row("admin") : []),
    ],
  };
}

const NO_PLACES: readonly string[] = [];

export function BusinessShell({
  places,
  isSuperAdmin,
  offered = false,
  bids = false,
  advances = false,
  notices = false,
  capabilities: everywhere = CAPABILITY_DEFAULTS,
  rewardsTestPlaces = NO_PLACES,
  person = { name: null, email: null },
  children,
}: {
  places: ShellPlace[];
  isSuperAdmin: boolean;
  /** Someone offered you a place (MESITA-7469): a dot on the capsule. */
  offered?: boolean;
  /** Who is signed in, for the Account row's initials (MESITA-7466). */
  person?: ShellPerson;
  /** The `bids` flag, as the server answered (MESITA-6544). */
  bids?: boolean;
  /** The `special_vouchers` flag: Activity lists Funding (MESITA-7762). */
  advances?: boolean;
  /** The `place_notices` flag: Loyalty lists Notifications (MESITA-8067). */
  notices?: boolean;
  /** Mesita's capabilities, as the server answered (MESITA-7700). */
  capabilities?: Capabilities;
  /** Where Rewards is open while its switch is off (MESITA-7708). */
  rewardsTestPlaces?: readonly string[];
  children: React.ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  // A remembered pick (MESITA-3152) counts only while you still run it, or,
  // for Mesita staff, who open any place, once the server confirms it still
  // opens (MESITA-3590: after a Reset it named a deleted place).
  const named = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.id));
  // The URL's place, else the last one opened this visit, else the first you run.
  const placeId = placeIdFromPathname(pathname) ?? named?.id ?? places[0]?.id ?? null;
  // The open place's capabilities: the menu, the tab and every page read these.
  const capabilities = useMemo(() => capabilitiesAt(everywhere, rewardsTestPlaces, placeId), [everywhere, rewardsTestPlaces, placeId]);
  const flags = useMemo(() => ({ bids, advances, notices, capabilities }), [bids, advances, notices, capabilities]);
  const mine = places.find((p) => p.id === placeId) ?? null;
  const shown = named?.id === placeId ? named : null;
  const current = mine || shown ? { name: shown?.name ?? mine?.name ?? null, photo: shown?.photo ?? mine?.photo ?? null, role: mine?.role ?? null } : null;
  // How many bids are live, on the Activity row (MESITA-6544): the light read every 30 s, only
  // with the flag on, a place chosen and the tab visible. Not on Activity ›
  // Bids itself, which reads every 5 s already (the badge keeps its last
  // count there and reads again as you leave).
  const onBidsPage = placeTabFromPathname(pathname, flags) === "past-bids";
  const liveBids = useLiveBids({ placeId, enabled: bids && !onBidsPage, intervalMs: BIDS_BADGE_POLL_MS });
  const locked = usePaymentsLocked(placeId, mine?.onboarded);
  const { switcher, rows } = menu(
    pathname,
    placeId,
    current,
    isSuperAdmin,
    needsStripeConnect(placeId),
    creditDecisionDot(placeId),
    liveBids.off ? 0 : (liveBids.data?.live.length ?? 0),
    locked,
    capabilities,
  );

  // A place someone offered you waits on Places.
  const offer = offered ? t("owner.label.offer") : null;
  // The capsule says your role under the place, except your own. With no
  // place open but some you run, it reads Choose a place.
  const card: Switcher = {
    ...switcher,
    ...(!placeId && places.length ? { name: t("tabs.label.chooseAPlace"), href: PLACES } : {}),
    role: mine?.role === "owner" ? null : switcher.role,
  };

  const { open, close, setOpenOn, button, drawer } = useMenuDrawer(pathname);

  // The top bar's title: the place, on every one of its pages.
  const title =
    switcher.active
      ? t("common.label.places")
      : pathname === ACCOUNT
        ? t("common.label.account")
        : placeId && pathname.startsWith(`${PLACES}/`)
          ? switcher.name
          : "Mesita";
  const liveNow = rows.find((r) => r.live)?.live;
  const dot = liveNow ? `${liveNow} live ${liveNow === 1 ? "bid" : "bids"}` : (rows.find((r) => r.dot)?.dot ?? null);

  const hasRows = !!placeId || isSuperAdmin;
  return (
    <div className="min-h-dvh">
      {/* Dark for everyone (MESITA-7500; white before, MESITA-7497).
          `.business-rail` swaps the tokens inside the menu only. 280px at
          every width (MESITA-7500; it was 312px), so a long place
          name has room. From lg the fixed rail; below lg the same menu as a drawer that slides in from
          the left (MESITA-6327), out of sight and out of the Tab order when
          closed. */}
      <aside
        id={MENU_ID}
        // As Expo draws it (Pato, 2026-12-20, MESITA-7500): the word, the two
        // capsules, the pages, the account at the foot. In a short window only
        // the pages scroll.
        ref={drawer}
        tabIndex={-1}
        aria-label={t("tabs.label.menu")}
        // A tap on any link (a row, the word) closes the drawer, even one to
        // the page already open.
        onClick={(e) => {
          if ((e.target as Element).closest("a")) close();
        }}
        className={cn(
          "business-rail bg-ds-ink text-ds-on-dark fixed inset-y-0 left-0 z-50 grid w-70 max-w-[calc(100vw_-_2.5rem)] grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] border-r border-border px-3 pt-[calc(1.5rem_+_env(safe-area-inset-top))] pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] outline-none",
          "transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none",
          "lg:visible lg:z-30 lg:translate-x-0 lg:pt-6 lg:pb-3 lg:shadow-none lg:transition-none",
          open ? "translate-x-0 shadow-ds-float" : "invisible -translate-x-full",
        )}
      >
        {/* The name on top (Pato, MESITA-3153, reversing MESITA-3151: "just
            say Mesita like in the consumer app"): the word "Mesita" in
            Outfit, as the consumer app's header draws it. No Beta tag here
            (MESITA-7465; it had one since MESITA-5741). */}
        <Link href={PLACES} className="mb-6 flex items-center self-start px-3">
          {/* The written word: the brand's wordmark family and tracking
              (--font-wordmark, --type-tracking-wordmark), loaded once by the
              root layout. */}
          <span className="font-wordmark text-ds-on-dark text-ds-title-2 leading-none font-bold tracking-(--type-tracking-wordmark) whitespace-nowrap select-none">Mesita</span>
        </Link>
        {/* Outside the rows' scroller: they stay put on a short window. */}
        <div className="mb-ds-lg flex flex-col">
          {/* One button: the place in use, and your role there when it is not yours. */}
          <PlaceSelector s={card} add={!placeId && !places.length && !isSuperAdmin} news={offer} />
        </div>
        <nav aria-label={t("tabs.label.business")} className="contents">
          {/* Only the rows scroll, so a short window still reaches every row
              (MESITA-3263). `-mx-1 px-1` keeps focus
              outlines from clipping at the edge. Flat: no indent, no line
              (Pato, 2026-12-18, MESITA-7453). */}
          <div role="group" aria-label={t("tabs.label.pages")} className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 py-0.5">
            {hasRows ? (
              rows.map((r) => <RailRow key={r.key} row={r} />)
            ) : places.length ? null : (
              <p className="text-ds-on-dark-muted px-ds-md py-ds-sm text-ds-subhead">{t("tabs.label.pagesAfterAdd")}</p>
            )}
          </div>
          <div className="mt-ds-lg self-end">
            <AccountSelector
              href={ACCOUNT}
              active={pathname === ACCOUNT}
              name={person.name || person.email || t("common.label.account")}
              face={initialsOf(person.name, person.email)}
              photo={person.photo ?? null}
            />
          </div>
        </nav>
      </aside>

      {/* The scrim: a tap on it closes the drawer. */}
      <div
        aria-hidden
        onClick={close}
        className={cn(
          "fixed inset-0 z-40 bg-ds-dim transition-opacity duration-200 motion-reduce:transition-none lg:hidden",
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
          <div className="pt-[env(safe-area-inset-top)] lg:pt-0 lg:pl-70">
            <AppBar />
          </div>
          <PhoneTop title={title} s={card} open={open} dot={dot} onOpen={() => setOpenOn(pathname)} button={button} />
        </div>
        <div className="lg:pl-70">
          {/* The pages read the open tab with the server's flags (MESITA-5661). */}
          <main className="mx-auto w-full px-4 pt-6 pb-ds-3xl sm:px-8 lg:px-12">
            <PlaceTabFlagsProvider value={flags}>{children}</PlaceTabFlagsProvider>
          </main>
        </div>
      </div>
    </div>
  );
}