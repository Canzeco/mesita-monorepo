"use client";

// The Business app's frame (MESITA-3103; menu Pato, 2026-11-02, MESITA-3136;
// the phone's dark menu, MESITA-6555, mirroring MESITA-6536):
//
//   Mesita    — on top: the word, as the consumer app draws it (MESITA-3153),
//            with no Beta tag (Pato's canvas, 2026-12-19, MESITA-7465)
//   <photo> <place> ⌄   — the place switcher, a plain row (MESITA-7465; it
//            <organization>  was a card that opened /places, MESITA-6852): it
//                            opens a list of every place you run, grouped by
//                            organization, then Add a place
//   Bids — the bids live now, behind the `bids` flag, their number in a wine
//            dot; a fire (MESITA-7465)
//   Activity — one row and one page (Pato, 2026-12-16, MESITA-7147: six rows
//            overwhelm); its sub-pages are pills under its header (ActivityTabs)
//   Profile · Premier · Commerce · Admin — the same list, no title over them
//            (Pato, 2026-12-16, MESITA-7177), flat under the switcher: no
//            indent and no line (Pato, 2026-12-18, MESITA-7453)
//     Commerce shows the onboarding steps until the place is onboarded
//     (MESITA-6353) and wears a white "Activate" pill until then;
//     Bids wears a padlock until then too (MESITA-7102, MESITA-7223).
//     Admin: Mesita super-admins only.
//   …
//   Account — the one row at the foot, by the account's initials (Pato,
//            2026-12-19, MESITA-7466: "i fucking hate more button"; More and
//            its menu lasted one PR, MESITA-7465): /account holds the email,
//            Sign out, Language, your organizations and Open Mesita.
//            Organization is a row in the switcher's list.
//
// Rows are 48px with 24px icons and 16px words, the bar 312px wide and
// near-black #0f0f0f (Pato, 2026-12-19, MESITA-7465: "keep bar dark, but make
// it feel more Instagram-ish than enterprise").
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
// Over the page column, on every page: the phone app's bar (AppBar,
// MESITA-6641), a line and "Get the app" to mesita.ai/business-portal; hidden while
// that app is later (lib/business-app-open.ts, MESITA-7225).
//
// Hiding a row is never the gate: every place door asks the server
// (business-* → place-access) and a stranger gets 404.

import { useMemo } from "react";
import Link from "next/link";
import { UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { usePathname } from "next/navigation";
import { ACTIVITY_META, PLACE_TAB_META } from "./place-tab-meta";
import { AppBar } from "./AppBar";
import { PlaceSwitcher } from "./PlaceSwitcher";
import { PhoneTop } from "./PhoneTop";
import { RailRow } from "./RailRow";
import { MENU_ID, type PlaceGroup, type Row, type ShellOrganization, type ShellPerson, type ShellPlace, type Switcher } from "./shell-menu";
import { useMenuDrawer } from "./use-menu-drawer";
import { initialsOf } from "@/lib/initials";
import { PlaceTabFlagsProvider } from "@/lib/place-tab";
import {
  ACCOUNT,
  ADD_PLACE,
  MONITOR_TABS,
  ORGANIZATIONS,
  PAYMENTS_LOCKED_TABS,
  PLACES,
  organizationHref,
  organizationIdFromPathname,
  placeHomeHref,
  placeIdFromPathname,
  placeTabFromPathname,
  placeTabHref,
  type PlaceTab,
} from "@/lib/routes";
import { creditDecisionDot, needsStripeConnect, usePaymentsLocked, useTrustedShellPlace } from "@/lib/shell-place";
import { BIDS_BADGE_POLL_MS } from "@/lib/bids";
import { ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";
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
  /** MESITA-6544: the `bids` flag, and how many bids are live here now. */
  bids: { on: boolean; live: number } = { on: false, live: 0 },
  /** Payments were never turned on here: Payments wears a white "Activate" pill
   *  (MESITA-6729) and Bids a padlock (MESITA-7102). */
  locked = false,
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
    return { key, label, icon, href, active: href ? under(href) : false, ...(locked && PAYMENTS_LOCKED_TABS.includes(key) ? { locked } : {}) };
  };
  const lit = (key: PlaceTab, also: readonly PlaceTab[]): Row => ({
    ...tab(key),
    active: !!placeId && also.some((k) => under(placeTabHref(placeId, k))),
  });
  return {
    switcher,
    // One list, no titles (Pato, 2026-12-16, MESITA-7177: "don't separate
    // sections in sidebar menu, all in the same list"). Activity is one row
    // (MESITA-7147, the phone's twin), lit on all of its sub-pages. Every page
    // shows even when its capability is off (MESITA-4732). Reviews lives inside
    // Profile (MESITA-3393).
    rows: [
      ...(bids.on ? [{ ...tab("bids"), live: bids.live }] : []),
      { ...lit("customers", MONITOR_TABS), key: "activity", ...ACTIVITY_META },
      tab("profile"),
      tab("premier"),
      // Payments, one row whether or not the place is onboarded
      // (MESITA-6353). A credit decision's dot (MESITA-5737), else the
      // white "Activate" pill while onboarding is unfinished (MESITA-6729),
      // else Connect Stripe's dot (MESITA-3384).
      {
        ...tab("payments"),
        ...(creditDot ? { dot: creditDot } : locked ? { badge: word("tabs.label.activate") } : connectStripe ? { dot: word("tabs.label.connectStripe") } : {}),
      },
      // Mesita staff only (MESITA-4534); the page 404s for anyone else.
      ...(isSuperAdmin ? [tab("admin")] : []),
    ],
  };
}
export function BusinessShell({
  places,
  isSuperAdmin,
  organizations = null,
  bids = false,
  person = { name: null, email: null },
  children,
}: {
  places: ShellPlace[];
  isSuperAdmin: boolean;
  /** MESITA-7443; null: not known, so nothing is asked and no row shows. */
  organizations?: (ShellOrganization & { owner: boolean })[] | null;
  /** Who is signed in, for the Account row's initials (MESITA-7466). */
  person?: ShellPerson;
  /** The `bids` flag, as the server answered (MESITA-6544). */
  bids?: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  const flags = useMemo(() => ({ bids }), [bids]);
  // A remembered pick (MESITA-3152) counts only while you still run it, or,
  // for Mesita staff, who open any place, once the server confirms it still
  // opens (MESITA-3590: after a Reset it named a deleted place).
  const named = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.id));
  // The URL's place, else the last one opened this visit, else the first you run.
  // On an organization's page, one of its places (MESITA-7443).
  const inOrganization = organizationIdFromPathname(pathname);
  const held = inOrganization && places.some((p) => p.organizationId === inOrganization) ? places.filter((p) => p.organizationId === inOrganization) : places;
  const remembered = held === places || held.some((p) => p.id === named?.id) ? named?.id : null;
  const placeId = placeIdFromPathname(pathname) ?? remembered ?? held[0]?.id ?? null;
  const mine = places.find((p) => p.id === placeId) ?? null;
  const shown = named?.id === placeId ? named : null;
  const current = mine || shown ? { name: shown?.name ?? mine?.name ?? null, photo: shown?.photo ?? mine?.photo ?? null, role: mine?.role ?? null } : null;
  // How many bids are live, on the Bids row (MESITA-6544): the light read every 30 s, only
  // with the flag on, a place chosen and the tab visible. Not on the Bids
  // page itself, which reads every 5 s already (the badge keeps its last
  // count there and reads again as you leave).
  const onBidsPage = placeTabFromPathname(pathname, flags) === "bids";
  const liveBids = useLiveBids({ placeId, enabled: bids && !onBidsPage, intervalMs: BIDS_BADGE_POLL_MS });
  const locked = usePaymentsLocked(placeId, mine?.onboarded);
  const { switcher, rows } = menu(
    pathname,
    placeId,
    current,
    isSuperAdmin,
    needsStripeConnect(placeId),
    creditDecisionDot(placeId),
    { on: bids, live: liveBids.off ? 0 : (liveBids.data?.live.length ?? 0) },
    locked,
  );

  // The organization: the one whose page is open, else the open place's. A
  // place the caller does not run (Mesita staff) names none.
  // Everyone has one of their own, made by itself (MESITA-7469): it is the
  // one shown when no place is open.
  const own = organizations?.find((o) => o.owner) ?? null;
  const organization =
    organizations?.find((o) => o.id === (inOrganization ?? (mine ? mine.organizationId : own?.id))) ?? (mine ? null : own);

  // The switcher's second line: the organization, always (MESITA-7476), even
  // when it repeats the place's name; else your role when you are not the owner.
  const card: Switcher = {
    ...switcher,
    organization: organization?.name ?? null,
    role: mine?.role === "owner" ? null : switcher.role,
  };
  // The switcher's list: every place you run, under its organization, which
  // says Yours or your role there; a place in none comes last, with no heading.
  const best = (held: ShellPlace[]): SeatRole | null => held.flatMap((p) => (p.role ? [p.role] : [])).sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? null;
  const listed = (held: ShellPlace[]) => held.map((p) => ({ id: p.id, name: p.name || t("common.label.place"), photo: p.photo, href: placeHomeHref(p.id, bids), current: p.id === placeId }));
  const loose = places.filter((p) => !organizations?.some((o) => o.id === p.organizationId));
  const groups: PlaceGroup[] = [
    ...(organizations ?? []).flatMap((o) => {
      const held = places.filter((p) => p.organizationId === o.id);
      return held.length ? [{ key: o.id, name: o.name, tag: o.owner ? t("tabs.label.yours") : roleLabel(best(held)), places: listed(held) }] : [];
    }),
    ...(loose.length ? [{ key: "none", name: null, tag: null, places: listed(loose) }] : []),
  ];
  // Organization, a row in the switcher's list (MESITA-7466); with two or
  // more, Account lists them.
  const onOrganization = pathname === ORGANIZATIONS || inOrganization !== null;
  // A place someone offered you waits on your own organization's page.
  const moreOrganization = organization
    ? {
        label: t("organization.label.organization"),
        href: organizationHref((own?.offered ? own : organization).id),
        badge: own?.offered ? t("organization.label.offer") : null,
      }
    : null;

  const account: Row = {
    key: "account",
    label: t("common.label.account"),
    icon: UserCircleIcon,
    href: ACCOUNT,
    active: pathname === ACCOUNT,
    face: initialsOf(person.name, person.email),
  };

  const { open, close, setOpenOn, button, drawer } = useMenuDrawer(pathname);

  // The top bar's title: the place, on every one of its pages.
  const title =
    onOrganization
      ? t("organization.label.organization")
      : switcher.active
      ? t("common.label.places")
      : pathname === ACCOUNT
        ? t("common.label.account")
        : placeId && pathname.startsWith(`${PLACES}/`)
          ? switcher.name
          : "Mesita";
  const liveNow = rows.find((r) => r.live)?.live;
  const dot = liveNow ? `${liveNow} live ${liveNow === 1 ? "bid" : "bids"}` : (rows.find((r) => r.dot)?.dot ?? null);

  const hasRows = !!placeId || isSuperAdmin;
  const switcherRow = (
    <PlaceSwitcher s={{ ...card, active: card.active || onOrganization }} pathname={pathname} groups={groups} addHref={ADD_PLACE} allHref={isSuperAdmin ? PLACES : null} organization={moreOrganization} account={{ label: account.label, href: ACCOUNT, face: account.face ?? "", active: pathname === ACCOUNT }} />
  );

  return (
    <div className="min-h-dvh">
      {/* Ink for everyone (MESITA-6555, the phone's menu from
          MESITA-6536, reversing MESITA-3297's staff-only dark rail).
          `.business-rail` swaps the tokens inside the menu only. 312px at
          every width (MESITA-7465; it was 288px), so a long organization
          name has room. From lg the fixed rail; below lg the same menu as a drawer that slides in from
          the left (MESITA-6327), out of sight and out of the Tab order when
          closed. */}
      <aside
        id={MENU_ID}
        // Three rows, as Instagram has them (Pato, 2026-12-19, MESITA-7493:
        // "more instagramish, vertically centered items"): the word on top, the
        // pages in the exact middle, the place at the foot. In a short window the
        // pages give way and scroll.
        ref={drawer}
        tabIndex={-1}
        aria-label={t("tabs.label.menu")}
        // A tap on any link (a row, the word) closes the drawer, even one to
        // the page already open.
        onClick={(e) => {
          if ((e.target as Element).closest("a")) close();
        }}
        className={cn(
          "business-rail bg-card text-foreground fixed inset-y-0 left-0 z-50 grid w-78 max-w-[calc(100vw_-_2.5rem)] grid-cols-1 grid-rows-[minmax(min-content,1fr)_minmax(0,auto)_minmax(min-content,1fr)] px-3 pt-[calc(1.75rem_+_env(safe-area-inset-top))] pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] outline-none",
          "transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none",
          "lg:visible lg:z-30 lg:translate-x-0 lg:pt-7 lg:pb-5 lg:shadow-none lg:transition-none",
          open ? "translate-x-0 shadow-xl" : "invisible -translate-x-full",
        )}
      >
        {/* The name on top (Pato, MESITA-3153, reversing MESITA-3151: "just
            say Mesita like in the consumer app"): the word "Mesita" in
            Outfit, as the consumer app's header draws it. No Beta tag here
            (MESITA-7465; it had one since MESITA-5741). */}
        <Link href={PLACES} className="mb-7 flex items-center self-start px-3">
          {/* The written word: the brand's wordmark family and tracking
              (--font-wordmark, --type-tracking-wordmark), loaded once by the
              root layout. */}
          <span className="font-wordmark text-foreground text-[1.625rem] leading-none font-bold tracking-(--type-tracking-wordmark) whitespace-nowrap select-none">Mesita</span>
        </Link>
        <nav aria-label={t("tabs.label.business")} className="contents">
          {/* Only the rows scroll, so a short window still reaches every row
              (MESITA-3263). `-mx-1 px-1` keeps focus
              outlines from clipping at the edge. Flat: no indent, no line
              (Pato, 2026-12-18, MESITA-7453). */}
          <div role="group" aria-label={t("tabs.label.pages")} className="-mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain px-1 py-0.5">
            {hasRows ? (
              rows.map((r) => <RailRow key={r.key} row={r} />)
            ) : (
              <>
                {switcherRow}
                <p className="text-muted-foreground px-3 py-2 text-sm">{t("tabs.label.pagesAfterAdd")}</p>
              </>
            )}
          </div>
          {/* The place, at the foot (Pato, 2026-12-19, MESITA-7493: "place at
              the foot"), outside the rows' scroller, so its list, which opens
              upward, is never clipped. With no place it sits in the middle, where the
              pages will be. */}
          {hasRows ? (
            <div role="group" aria-label={t("common.label.place")} className="self-end">
              {switcherRow}
            </div>
          ) : null}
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
          <div className="pt-[env(safe-area-inset-top)] lg:pt-0 lg:pl-78">
            <AppBar />
          </div>
          <PhoneTop title={title} s={card} open={open} dot={dot} onOpen={() => setOpenOn(pathname)} button={button} />
        </div>
        <div className="lg:pl-78">
          {/* The pages read the open tab with the server's flags (MESITA-5661). */}
          <main className="mx-auto w-full px-4 pt-6 pb-10 sm:px-8 sm:pb-12 lg:px-12 lg:pb-16">
            <PlaceTabFlagsProvider value={flags}>{children}</PlaceTabFlagsProvider>
          </main>
        </div>
      </div>
    </div>
  );
}