"use client";

// The Business app's frame (MESITA-3103; menu Pato, 2026-11-02, MESITA-3136):
//
//   Mesita    — on top: the word, as the consumer app draws it (MESITA-3153)
//   Place
//   ┌ <place>  — Places: the current place by photo and name; opens /places
//   │            to switch between the places you run
//   ├ + Add a place — /add: find a place on Mesita or Google Maps and claim
//   └            it (MESITA-6273); one card with the place (MESITA-6274)
//   ┌ Monitor (MESITA-4528; was Operations) ───┐
//   │ Customers · Views · Visits · Vouchers ·    │
//   │ Gifts · Payouts                            │
//   └────────────────────────────────────────────┘
//   ┌ Manage (MESITA-4528; Capabilities folded in) ┐
//   │ Profile · Premier · Payments · General       │  General: Reservations,
//   └───────────────────────────────────────────────┘  Money, Settings,
//     Onboard in place of Payments until                Admin (staff), All
//     the first line is approved (MESITA-5683), from
//     the first frame and one-way (MESITA-5865)
//   …
//   Account   — at the foot: one row to /account (email, sign-out live there)
//
// The place's pages sit in two labelled groups (Pato: "if you use boxes it's
// clearer to understand"). No colour (Pato, MESITA-3148, reversing
// MESITA-3144: "red and blue look bad… minimalist… think Apple"): grey
// labels, monochrome icons, the open page a soft grey pill. There is no tab row on the page: the menu is the only
// navigation ("don't make the horizontal menu, it's redundant"); Preview is
// a button on Profile.
//
// The current place is the one in the URL, else the last place you opened
// this visit, else the first you run. The menu is never empty (Pato,
// MESITA-3137, reversing MESITA-3126): with no place at all both boxes still
// show, every row greyed until you choose one. Its name comes from the place
// layout (`ShellPlaceName`), so
// staff see the real name of any place they open. From lg the side menu is
// the only menu (MESITA-3119: no tab row beside it).
//
// Below lg (MESITA-6321, Pato 2026-12-07: managers work on their phone): no
// side menu. A bottom bar of four sections, Place · Monitor · Manage ·
// Account, and on top the current place's name over the open section's pages
// as text tabs that scroll sideways, the open one underlined (style A of the
// three mock-ups). Monitor and Manage reopen the page last used in them this
// visit. The rows are the same `menu()` rows the side menu draws.
//
// The brand (MESITA-5673, Docs › Design §B): the near-black is Mesita
// Business's action colour, so it is never the rail's own fill for an owner
// (Mesita staff's dark rail is that near-black); the rail keeps no colour
// (MESITA-3148): the open page a soft grey pill, the dot a quiet grey.
//
// Hiding a row is never the gate: every place door asks the server
// (business-* → place-access) and a stranger gets 404.

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Icon } from "@phosphor-icons/react";
import {
  ChartLineUpIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  StorefrontIcon,
  UserCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { PLACE_TAB_META } from "./place-tab-meta";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { PlaceTabFlagsProvider } from "@/lib/place-tab";
import { ACCOUNT, ADD_PLACE, PLACES, placeIdFromPathname, placeTabHref, type PlaceTab } from "@/lib/routes";
import { creditDecisionDot, needsStripeConnect, useNeedsOnboarding, useTrustedShellPlace } from "@/lib/shell-place";
import { cn } from "@/lib/utils";

/** The rail is drawn from lg only (MESITA-6321). */
const WIDE_INLINE = "hidden lg:inline";
const WIDE_FLEX = "hidden lg:flex";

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
type Row = { key: string; label: string; icon: Icon; href: string | null; active: boolean; dot?: string };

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
  /** `genesis_onboard` is on and the server said this place is not onboarded
   *  yet: Onboard stands in place of Offers and Credit (MESITA-5683). */
  onboarding: boolean,
  /** MESITA-5737: the unread credit line decision's words, or null. */
  creditDot: string | null = null,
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
      monitor: [tab("customers"), tab("views"), tab("visits"), tab("vouchers"), tab("gifts"), tab("payouts")],
      manage: [
        // Reviews lives inside Profile (MESITA-3393).
        tab("profile"),
        tab("premier"),
        // Until the place's first credit line is approved (Stripe and the
        // Credit Account come first), Onboard (MESITA-5597, Genesis A1: the
        // three steps before a place sells credits) stands in place of the
        // two pages it unlocks; after, Offers and Credit and no Onboard, for
        // good (MESITA-5683, Pato 2026-12-04; one-way, MESITA-5865). Only while `genesis_onboard` is on: off, Offers
        // and Credit, as before. The pages redirect the same way on the
        // server; the rows only follow.
        // One quiet dot until the place's Stripe account can charge
        // (MESITA-3384), on the page that leads with the Connect card.
        // MESITA-5737: one dot, the same way, while Mesita's decision on a
        // credit line request is unread, on the row whose page shows it:
        // Onboard before the place is onboarded, Credit after.
        ...(onboarding
          ? [{ ...tab("onboard"), ...(creditDot ? { dot: creditDot } : connectStripe ? { dot: "Connect Stripe" } : {}) }]
          : [
              // Offers and Credit are one page, Payments (MESITA-6275, Pato
              // 2026-12-06), so both dots land on its row.
              { ...tab("payments"), ...(creditDot ? { dot: creditDot } : connectStripe ? { dot: "Connect Stripe" } : {}) },
            ]),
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

/** The Place card (MESITA-6274, Pato: "the choose place and [add a] place
 *  buttons are not harmonic"): one bordered card of two rows, the current
 *  place (Pato, MESITA-3136: "Places (Place)") over a hairline, then Add a
 *  place (MESITA-6273). Both rows share one 28px leading slot and one text
 *  column, so the avatar and the plus line up, and so do the name and
 *  "Add a place". No shadow: nothing else in the rail has one. */
const CARD_ROW =
  "flex items-center justify-center gap-3 px-1.5 transition-colors focus-visible:-outline-offset-2 lg:justify-start lg:px-2.5";

function PlaceCard({ s, add }: { s: Switcher; add: Row }) {
  return (
    <div className="border-border bg-card rounded-lg border">
      <Link
        href={s.href}
        title={s.hasPlace ? `${s.name}: switch place` : "Places"}
        aria-label={s.hasPlace ? `${s.name}, switch place` : "Places"}
        aria-current={s.active ? "page" : undefined}
        className={cn(CARD_ROW, "h-12 rounded-t-[calc(var(--radius-lg)-1px)]", s.active ? "bg-muted" : "hover:bg-muted/60")}
      >
        {s.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.photo} alt="" className="size-7 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-md">
            <StorefrontIcon size={18} aria-hidden />
          </span>
        )}
        <span className={cn("min-w-0 flex-1 flex-col", WIDE_FLEX)}>
          <span className="truncate text-sm leading-tight font-semibold">{s.name}</span>
          <span className="text-muted-foreground truncate text-xs leading-tight">{s.role ?? "Places"}</span>
        </span>
      </Link>
      <Link
        href={add.href ?? ADD_PLACE}
        aria-label={add.label}
        aria-current={add.active ? "page" : undefined}
        className={cn(
          CARD_ROW,
          "border-border h-10 rounded-b-[calc(var(--radius-lg)-1px)] border-t text-sm",
          add.active ? "bg-muted text-foreground font-medium" : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
        )}
      >
        <span className="flex size-7 shrink-0 items-center justify-center">
          <PlusIcon size={18} weight={add.active ? "bold" : "regular"} aria-hidden />
        </span>
        <span className={cn("min-w-0 flex-1 truncate", WIDE_INLINE)}>{add.label}</span>
      </Link>
    </div>
  );
}

/** A group's title; one style for Place, Monitor and Manage. */
function GroupLabel({ label }: { label: string }) {
  return <p className={cn("text-muted-foreground h-7 items-center px-3 text-xs font-semibold", WIDE_FLEX)}>{label}</p>;
}

/** A labelled group of rows; below lg only the rows' icons show. */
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
const ROW =
  "flex h-10 items-center justify-center gap-3 rounded-lg px-1.5 text-sm transition-colors lg:justify-start lg:px-3";

function RailRow({ row }: { row: Row }) {
  const RowIcon = row.icon;
  const inner = (
    <>
      <span className="flex w-5 shrink-0 justify-center">
        {/* Solid on the open page (Pato, MESITA-3235). */}
        <RowIcon size={20} weight={row.active ? "fill" : "regular"} aria-hidden />
      </span>
      <span className={cn("min-w-0 flex-1 truncate", WIDE_INLINE)}>{row.label}</span>
      {row.dot ? (
        <span
          className="bg-muted-foreground/60 absolute top-2 right-2 size-1.5 rounded-full lg:static lg:shrink-0"
          aria-hidden
        />
      ) : null}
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
      aria-label={row.dot ? `${row.label}: ${row.dot}` : row.label}
      aria-current={row.active ? "page" : undefined}
      // Below lg the rail is icons only (w-16); the label returns at lg.
      className={cn(
        ROW,
        row.dot && "relative",
        row.active ? "bg-muted text-foreground font-medium" : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
      )}
    >
      {inner}
    </Link>
  );
}

type Section = "place" | "monitor" | "manage" | "account";

/** The page last opened in Monitor and in Manage this visit (MESITA-6321): a
 *  bottom bar tap returns there. A module value, written after each
 *  navigation, never read by the server's render. */
const lastTab: { monitor?: string; manage?: string } = {};

/** A section's bar target: its remembered page if this place still shows it,
 *  else its first row; null while there is no place. */
function sectionHref(rows: Row[], remembered: string | undefined): string | null {
  return (rows.find((r) => r.key === remembered) ?? rows[0])?.href ?? null;
}

/** Below lg: the place's name, then the open section's pages as text tabs in
 *  one row that scrolls sideways (MESITA-6321, style A). */
function PhoneTop({ name, photo, role, rows }: { name: string; photo: string | null; role: string | null; rows: Row[] | null }) {
  const strip = useRef<HTMLDivElement>(null);
  const activeKey = rows?.find((r) => r.active)?.key ?? null;
  // The open page's tab scrolls into view, without moving the page.
  useEffect(() => {
    const box = strip.current;
    const tab = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !tab) return;
    const left = tab.offsetLeft - box.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < box.scrollLeft || right > box.scrollLeft + box.clientWidth) box.scrollLeft = left - 24;
  }, [activeKey]);
  return (
    <header className="border-border bg-card sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-12 items-center gap-2.5 px-4">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="size-7 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-md">
            <StorefrontIcon size={18} aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-sm leading-tight font-semibold">{name}</span>
        {role ? <span className="text-muted-foreground shrink-0 text-xs">{role}</span> : null}
      </div>
      {rows ? (
        <div
          ref={strip}
          role="navigation"
          aria-label="Pages"
          className="-mb-px flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {rows.map((r) =>
            r.href ? (
              <Link
                key={r.key}
                href={r.href}
                aria-current={r.active ? "page" : undefined}
                aria-label={r.dot ? `${r.label}: ${r.dot}` : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 pt-2 pb-2.5 text-[15px] whitespace-nowrap transition-colors",
                  r.active ? "border-foreground text-foreground font-semibold" : "text-muted-foreground hover:text-foreground border-transparent",
                )}
              >
                {r.label}
                {r.dot ? <span className="bg-muted-foreground/60 size-1.5 rounded-full" aria-hidden /> : null}
              </Link>
            ) : (
              <span
                key={r.key}
                aria-disabled
                className="text-muted-foreground shrink-0 border-b-2 border-transparent px-2.5 pt-2 pb-2.5 text-[15px] whitespace-nowrap opacity-40"
              >
                {r.label}
              </span>
            ),
          )}
        </div>
      ) : null}
    </header>
  );
}

type BarItem = { key: Section; label: string; icon: Icon; href: string | null; active: boolean; dot: boolean };

/** Below lg: the four sections at the foot (MESITA-6321), flat, icon over
 *  label, the open one solid and near-black, as the rail draws its rows. */
function PhoneBar({ items }: { items: BarItem[] }) {
  return (
    <nav
      aria-label="Sections"
      className="border-border bg-card fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {items.map((it) => {
        const ItemIcon = it.icon;
        const inner = (
          <>
            <span className="relative">
              <ItemIcon size={24} weight={it.active ? "fill" : "regular"} aria-hidden />
              {it.dot ? <span className="bg-muted-foreground/70 absolute -top-0.5 -right-1.5 size-1.5 rounded-full" aria-hidden /> : null}
            </span>
            {it.label}
          </>
        );
        const cls = "flex h-16 flex-col items-center justify-center gap-1 text-[11px] leading-none";
        return it.href ? (
          <Link
            key={it.key}
            href={it.href}
            aria-current={it.active ? "page" : undefined}
            className={cn(cls, it.active ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground font-medium")}
          >
            {inner}
          </Link>
        ) : (
          <span key={it.key} aria-disabled title={`${it.label}: choose a place first`} className={cn(cls, "text-muted-foreground font-medium opacity-40")}>
            {inner}
          </span>
        );
      })}
    </nav>
  );
}

export function BusinessShell({
  places,
  isSuperAdmin,
  onboard = false,
  children,
}: {
  places: ShellPlace[];
  isSuperAdmin: boolean;
  /** The `genesis_onboard` flag, as the server answered (MESITA-5597). */
  onboard?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const flags = useMemo(() => ({ onboard }), [onboard]);
  // A remembered pick (MESITA-3152) counts only while you still run it, or,
  // for Mesita staff, who open any place, once the server confirms it still
  // opens (MESITA-3590: after a Reset it named a deleted place).
  const named = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.id));
  // The URL's place, else the last one opened this visit, else the first you run.
  const placeId = placeIdFromPathname(pathname) ?? named?.id ?? places[0]?.id ?? null;
  const mine = places.find((p) => p.id === placeId) ?? null;
  const shown = named?.id === placeId ? named : null;
  const current = mine || shown ? { name: shown?.name ?? mine?.name ?? null, photo: shown?.photo ?? mine?.photo ?? null, role: mine?.role ?? null } : null;
  // MESITA-5865: the place list's answer from the first frame; the layouts'
  // and the pages' later reads win, and a "not yet" is asked again on every
  // navigation, so an approval shows on the next one.
  const notOnboarded = useNeedsOnboarding(placeId, mine?.onboarded, onboard, pathname);
  const { account, switcher, add, place } = menu(
    pathname,
    placeId,
    current,
    isSuperAdmin,
    needsStripeConnect(placeId),
    onboard && notOnboarded,
    creditDecisionDot(placeId),
  );

  // Below lg (MESITA-6321): which of the four sections this page is in. Card
  // payments (/money) is reached from Monitor's pages; any other place page
  // not in a list (Reviews, Onboard's steps) sits under Manage.
  const onMonitor = place.monitor.some((r) => r.active) || (!!placeId && pathname.startsWith(placeTabHref(placeId, "money")));
  const section: Section | null =
    switcher.active || add.active
      ? "place"
      : account.active
        ? "account"
        : onMonitor
          ? "monitor"
          : placeId && pathname.startsWith(`${PLACES}/`)
            ? "manage"
            : null;
  const activeKey = (section === "monitor" ? place.monitor : section === "manage" ? place.manage : []).find((r) => r.active)?.key;
  useEffect(() => {
    if ((section === "monitor" || section === "manage") && activeKey) lastTab[section] = activeKey;
  }, [section, activeKey]);
  const bar: BarItem[] = [
    { key: "place", label: "Place", icon: StorefrontIcon, href: PLACES, active: section === "place", dot: false },
    {
      key: "monitor",
      label: "Monitor",
      icon: ChartLineUpIcon,
      href: sectionHref(place.monitor, lastTab.monitor),
      active: section === "monitor",
      dot: place.monitor.some((r) => r.dot),
    },
    {
      key: "manage",
      label: "Manage",
      icon: SlidersHorizontalIcon,
      href: sectionHref(place.manage, lastTab.manage),
      active: section === "manage",
      dot: place.manage.some((r) => r.dot),
    },
    { key: "account", label: "Account", icon: UserCircleIcon, href: ACCOUNT, active: section === "account", dot: false },
  ];

  return (
    // --bar-h: the phone bar's height, so a page's sticky foot (save bar,
    // alerts) sits above it; 0 from lg, where there is no bar.
    <div className="min-h-dvh [--bar-h:calc(4rem_+_env(safe-area-inset-bottom))] lg:[--bar-h:0px]">
      {/* Dark for Mesita staff only (Pato, MESITA-3297); owners and editors
          keep the light rail (MESITA-3116). `.staff-rail` swaps the tokens, so
          every row below is drawn the same way in both. From lg only. */}
      <aside
        className={cn(
          "border-border bg-card text-foreground fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r px-3 pt-5 pb-3 lg:flex",
          isSuperAdmin && "staff-rail",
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
              and Account stays put (MESITA-3263). `-mx-1 px-1` keeps focus
              outlines and the place card's border from clipping at the edge. */}
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 py-0.5">
            {/* "Place" over the switcher, as Monitor and Manage over
                theirs (Pato, MESITA-3156: "just to keep symmetry"). */}
            <div role="group" aria-label="Place" className="flex flex-col gap-0.5">
              <GroupLabel label="Place" />
              <PlaceCard s={switcher} add={add} />
            </div>
            <Group label="Monitor" rows={place.monitor} />
            <Group label="Manage" rows={place.manage} />
          </div>
          {/* Account sits at the foot (Pato, MESITA-3136). */}
          <div className="border-border mt-2 shrink-0 border-t pt-2">
            <RailRow row={account} />
          </div>
        </nav>
      </aside>

      <PhoneTop
        name={switcher.name}
        photo={switcher.photo}
        role={switcher.role}
        rows={section === "monitor" ? place.monitor : section === "manage" ? place.manage : null}
      />

      <div className="lg:pl-60">
        {/* The pages read the open tab with the server's flags (MESITA-5661). */}
        <main className="mx-auto w-full px-4 pt-5 pb-[calc(var(--bar-h)_+_2.5rem)] sm:px-6 sm:pt-8 lg:px-8 lg:pb-10">
          <PlaceTabFlagsProvider value={flags}>{children}</PlaceTabFlagsProvider>
        </main>
      </div>

      <PhoneBar items={bar} />
    </div>
  );
}
