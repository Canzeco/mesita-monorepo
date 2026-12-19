"use client";

// The Business app's frame (MESITA-3103; menu Pato, 2026-11-02, MESITA-3136;
// the phone's dark menu, MESITA-6555, mirroring MESITA-6536):
//
//   Mesita    — on top: the word, as the consumer app draws it (MESITA-3153)
//   [<photo> <place> ⇅]  — the place card, one step lighter than the menu and
//            <role>          itself the switch (MESITA-6852, no pill): a 40px
//                            photo, the name on one line, the role, an up-down
//                            caret; it opens /places, your places and a search
//   Bids — the bids live now, behind the `bids` flag, their number in a wine dot
//   Activity — one row and one page (Pato, 2026-12-16, MESITA-7147: six rows
//            overwhelm); its sub-pages are pills under its header (ActivityTabs)
//   Profile · Premier · Payments · Admin — the same list, no title over them
//            (Pato, 2026-12-16, MESITA-7177), flat under the switcher: no
//            indent and no line (Pato, 2026-12-18, MESITA-7453)
//     Payments shows the onboarding steps until the place is onboarded
//     (MESITA-6353) and wears a blue "Activate" box until then;
//     Bids wears a padlock until then too (MESITA-7102, MESITA-7223).
//     Admin: Mesita super-admins only.
//   …
//   Organization — at the foot, over Account (MESITA-7453): its page. The
//            switcher's second line says its name.
//   Account — at the foot, one row under a hairline (MESITA-6720), wearing
//            the initials (MESITA-7453, no photo): /account holds the email,
//            Sign out, your organizations and Open Mesita
//
// The menu is ink (#141414, MESITA-6781; dark grey MESITA-6691; plum MESITA-6661; wine MESITA-6651; hot pink MESITA-6644; it was
// near-black, MESITA-6555, reversing MESITA-3297's staff-only dark rail and
// MESITA-3148's "no colour"): white rows, the open page a white-20% pill. Profile's sections and
// Activity's sub-pages are pills on the page, never menu rows; Preview is a
// button on Profile.
//
// The current place is the one in the URL, else the last place you opened
// this visit, else the first you run. The menu is never empty (Pato,
// MESITA-3137, reversing MESITA-3126): with no place at all every row still
// shows, greyed until you choose one. Its name comes from the place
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
import { usePathname } from "next/navigation";
import { BuildingsIcon, PlusIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { ACTIVITY_META, PLACE_TAB_META } from "./place-tab-meta";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { AppBar } from "./AppBar";
import { PlaceCard } from "./PlaceCard";
import { PhoneTop } from "./PhoneTop";
import { RailRow } from "./RailRow";
import { MENU_ID, type AccountFace, type Row, type ShellOrganization, type ShellPlace, type Switcher } from "./shell-menu";
import { useMenuDrawer } from "./use-menu-drawer";
import { OrganizationSetup } from "@/components/organization/OrganizationSetup";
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
  placeIdFromPathname,
  placeTabFromPathname,
  placeTabHref,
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
  /** MESITA-6544: the `bids` flag, and how many bids are live here now. */
  bids: { on: boolean; live: number } = { on: false, live: 0 },
  /** Payments were never turned on here: Payments wears a blue "Activate" box
   *  (MESITA-6729) and Bids a padlock (MESITA-7102). */
  locked = false,
  /** The Account row's face (MESITA-6846). */
  face: AccountFace | null = null,
): { account: Row; switcher: Switcher; add: Row; rows: Row[] } {
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const account: Row = { key: "account", label: word("common.label.account"), icon: UserCircleIcon, href: ACCOUNT, active: pathname === ACCOUNT, ...(face ? { face } : {}) };
  const role = roleLabel(place?.role) ?? (isSuperAdmin ? word("tabs.label.mesitaStaff") : null);
  const switcher: Switcher = {
    href: PLACES,
    active: pathname === PLACES || pathname === ADD_PLACE || pathname.startsWith("/claim/"),
    name: placeId ? place?.name || word("common.label.place") : word("tabs.label.chooseAPlace"),
    photo: placeId ? (place?.photo ?? null) : null,
    role: placeId ? role : null,
    hasPlace: !!placeId,
  };
  // Add a place (MESITA-6273): its own row under the switcher, never greyed.
  const add: Row = { key: "add", label: word("tabs.label.addAPlace"), icon: PlusIcon, href: ADD_PLACE, active: pathname === ADD_PLACE };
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
    account,
    switcher,
    add,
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
      // blue "Activate" box while onboarding is unfinished (MESITA-6729),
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
  face = null,
  children,
}: {
  places: ShellPlace[];
  isSuperAdmin: boolean;
  /** MESITA-7443; null: not known, so nothing is asked and no row shows. */
  organizations?: (ShellOrganization & { owner: boolean })[] | null;
  /** The signed-in account's face on the Account row (MESITA-6846). */
  face?: AccountFace | null;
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
  const { account, switcher, add, rows } = menu(
    pathname,
    placeId,
    current,
    isSuperAdmin,
    needsStripeConnect(placeId),
    creditDecisionDot(placeId),
    { on: bids, live: liveBids.off ? 0 : (liveBids.data?.live.length ?? 0) },
    locked,
    face,
  );

  // The organization: the one whose page is open, else the open place's. A
  // place the caller does not run (Mesita staff) names none.
  const organization =
    organizations?.find((o) => o.id === (inOrganization ?? (mine ? mine.organizationId : organizations[0]?.id))) ?? null;
  // An owner whose places have no business yet names it first; so does a new
  // account (MESITA-7443). Mesita staff are never stopped, nor is anyone on
  // someone else's team; Account and a team invite always open.
  const unnamed = places.filter((p) => p.role === "owner" && !p.organizationId);
  const asks = organizations !== null && (unnamed.length > 0 || (!isSuperAdmin && places.length === 0 && organizations.length === 0));
  const stopped = asks && !isSuperAdmin && pathname !== ACCOUNT && !pathname.startsWith("/join/");
  const showOrganization = organization !== null || (asks && (mine === null || mine.role === "owner"));

  // The one switcher's second line: the organization, unless it only repeats
  // the place's own name (a one-place owner), then the role (MESITA-7453).
  const card: Switcher = { ...switcher, organization: organization && organization.name !== switcher.name ? organization.name : null };
  // Organization, a row at the foot over Account; with two or more, Account
  // lists them.
  const organizationRow: Row | null = showOrganization
    ? {
        key: "organization",
        label: organization ? t("organization.label.organization") : t("organization.label.nameIt"),
        icon: BuildingsIcon,
        href: organization ? organizationHref(organization.id) : ORGANIZATIONS,
        active: pathname === ORGANIZATIONS || inOrganization !== null,
        ...(organization?.offered ? { badge: t("organization.label.offer") } : {}),
      }
    : null;

  const { open, close, setOpenOn, button, drawer } = useMenuDrawer(pathname);

  // The top bar's title: the place, on every one of its pages.
  const title =
    pathname === ORGANIZATIONS || inOrganization
      ? t("organization.label.organization")
      : switcher.active || add.active
      ? t("common.label.places")
      : account.active
        ? t("common.label.account")
        : placeId && pathname.startsWith(`${PLACES}/`)
          ? switcher.name
          : "Mesita";
  const liveNow = rows.find((r) => r.live)?.live;
  const dot = liveNow ? `${liveNow} live ${liveNow === 1 ? "bid" : "bids"}` : (rows.find((r) => r.dot)?.dot ?? null);

  return (
    <div className="min-h-dvh">
      {/* Ink for everyone (MESITA-6555, the phone's menu from
          MESITA-6536, reversing MESITA-3297's staff-only dark rail).
          `.business-rail` swaps the tokens inside the menu only. 288px at
          every width, the phone's MENU_WIDTH, so the place card's name
          has room. From lg the fixed rail; below lg the same menu as a drawer that slides in from
          the left (MESITA-6327), out of sight and out of the Tab order when
          closed. */}
      <aside
        id={MENU_ID}
        ref={drawer}
        tabIndex={-1}
        aria-label={t("tabs.label.menu")}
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
        <Link href={PLACES} title={t("tabs.label.mesitaBeta")} className="mb-5 flex h-10 shrink-0 items-center px-3">
          {/* The written word: the brand's wordmark family and tracking
              (--font-wordmark, --type-tracking-wordmark), loaded once by the
              root layout. */}
          <span className="font-wordmark text-foreground text-2xl leading-none font-bold tracking-(--type-tracking-wordmark) whitespace-nowrap select-none">
            Mesita
            <MesitaBetaTag />
          </span>
        </Link>
        <nav aria-label={t("tabs.label.business")} className="flex min-h-0 flex-1 flex-col">
          {/* Only the rows scroll, so a short window still reaches every row
              and the foot tiles stay put (MESITA-3263). `-mx-1 px-1` keeps focus
              outlines and the place card's border from clipping at the edge. */}
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 py-0.5">
            <div role="group" aria-label={t("common.label.place")}>
              <PlaceCard s={card} />
            </div>
            {/* Flat: no indent, no line (Pato, 2026-12-18, MESITA-7453). */}
            <div role="group" aria-label={t("tabs.label.pages")} className="mt-2 flex flex-col gap-0.5">
              {rows.map((r) => <RailRow key={r.key} row={r} />)}
            </div>
          </div>
          {/* The foot (MESITA-6720, Pato: "remove the ugly two buttons below
              and just call it Account"): one menu row, Account, above a
              hairline. Open Mesita lives on the Account page. */}
          <div className="border-border mt-2 flex shrink-0 flex-col border-t pt-2">
            {organizationRow ? <RailRow row={organizationRow} /> : null}
            <RailRow row={account} />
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
          <PhoneTop title={title} s={card} open={open} dot={dot} onOpen={() => setOpenOn(pathname)} button={button} />
        </div>
        <div className="lg:pl-72">
          {/* The pages read the open tab with the server's flags (MESITA-5661). */}
          <main className="mx-auto w-full px-4 pt-6 pb-10 sm:px-8 sm:pb-12 lg:px-12 lg:pb-16">
            <PlaceTabFlagsProvider value={flags}>{stopped ? <OrganizationSetup key={unnamed.map((p) => p.id).join()} /> : children}</PlaceTabFlagsProvider>
          </main>
        </div>
      </div>
    </div>
  );
}