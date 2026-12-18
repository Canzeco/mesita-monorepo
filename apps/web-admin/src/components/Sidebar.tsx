"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { ShieldCheckIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { BILLING_TEST_PARENT } from "@/app/(app)/billing-test/nav";
import { COST_PARENT } from "@/app/(app)/cost/nav";
import { LOGS_PARENT } from "@/app/(app)/logs/nav";
import { DB_PARENT } from "@/app/(app)/manage-database/nav";
import { MULTIPLE_PLACES_PARENT } from "@/app/(app)/manage-multiple/nav";
import { SINGLE_PLACE_PARENT } from "@/app/(app)/manage-single/nav";
import { MANAGE_RESERVATIONS_PARENT } from "@/app/(app)/manage-reservations/nav";
import { FAMILIES_PARENT } from "@/app/(app)/families/nav";
import { SECURITY_PARENT } from "@/app/(app)/security/nav";
import { CONSUMERS_PARENT } from "@/app/(app)/consumers/nav";
import { MANAGERS_PARENT } from "@/app/(app)/managers/nav";
import { VERIFICATIONS_PARENT } from "@/app/(app)/verifications/nav";
import { REPORTS_PARENT } from "@/app/(app)/reports/nav";
import { NOTIFICATIONS_PARENT } from "@/app/(app)/notifications/nav";
import { CREDIT_LINES_PARENT, creditLinesBadge } from "@/app/(app)/credit-lines/nav";
import {
  CREATION_PARENT,
  UPRICH_PARENT,
} from "@/app/(app)/enricher-config/nav";
import { EDITION_PARENT } from "@/app/(app)/edition-config/nav";
import { FILTERS_PARENT } from "@/app/(app)/filters-config/nav";
import { RESERVATIONS_PARENT } from "@/app/(app)/reservations-config/nav";
import { PAYMENTS_PARENT } from "@/app/(app)/payments/nav";
import { isNavActive } from "@/lib/nav-active";
import { FOCUS_RING_ON_DARK_CLASS } from "@/components/admin-ui";

type SidebarProps = {
  onNavigate?: () => void;
  /** Credit lines' pending badge. AppShell reads it once per navigation
   *  (useRailBadges) and hands the same value to both rail copies, so
   *  the always-mounted drawer does not double the request (MESITA-6013). */
  creditBadge?: string | null;
  /** How many reports are open (MESITA-7148), read the same way. */
  reportsBadge?: string | null;
  /** How many verification requests wait (MESITA-7323), read the same way. */
  verificationsBadge?: string | null;
};

type NavItem = {
  href: string;
  label: string;
  Icon: Icon;
};

// Labels never repeat their section heading, so no item ends in "Config"
// (MESITA-1073).
// Each label lives in its route's nav.ts; the Sidebar is their only consumer.
const ACCOUNT_NAV: NavItem = { href: "/account", label: "Account", Icon: UserCircleIcon };

// The rail (MESITA-7316, Pato, 2026-12-17: fewer sections): Places · People ·
// Settings · Activity, with Account at the foot (MESITA-3261). Places and
// People are what staff look up; Settings is every page where something is
// set; Activity is what happened. Payouts and System left as sections:
// Refunds is a tab of Logs, Database, Notifications and Limits are settings.

// Places — the places Mesita lists, MANY at once, then ONE (MESITA-2084),
// then every reservation ticket (MESITA-3960; its policy stays on
// Settings › Reservations), then each place's credit line.
export const PLACES_NAV: NavItem[] = [
  MULTIPLE_PLACES_PARENT,
  SINGLE_PLACE_PARENT,
  MANAGE_RESERVATIONS_PARENT,
  CREDIT_LINES_PARENT,
];

// People — every guest, everyone who runs a place on Mesita Business
// (MESITA-5386), the people waiting to become one (MESITA-5699), what guests
// and places report (MESITA-7148), and last who may operate this console.
// Admins is a plural noun: the row lists WHO has access; route and EFs stay
// `admin-config` / `admin-*`.
export const PEOPLE_NAV: NavItem[] = [
  CONSUMERS_PARENT,
  MANAGERS_PARENT,
  VERIFICATIONS_PARENT,
  REPORTS_PARENT,
  { href: "/admin-config", label: "Admins", Icon: ShieldCheckIcon },
];

/**
 * Settings (the heading read Configurations until MESITA-7316). THE PAGE SET
 * IS CODE-DEFINED: this array is the SoT, never mirror the list into a doc, a
 * comment or a skill file (MESITA-1225). Anything that needs the set imports
 * it.
 *
 * The order: a place's life (Atlas, Creation, Updation, Edition,
 * and what a build costs), then a guest's night (Discovery, Reservations,
 * Prices, Notifications, Limits), and Database last, because it is the
 * dangerous one. Memo left the rail while its chat is off (MESITA-7306); its
 * page stays at /memo-config.
 */
export const CONFIGURATIONS_NAV: NavItem[] = [
  FAMILIES_PARENT,
  CREATION_PARENT,
  UPRICH_PARENT,
  EDITION_PARENT,
  // Cost: the per-place bill, driven by Updation's schedule (MESITA-4518).
  COST_PARENT,
  FILTERS_PARENT,
  RESERVATIONS_PARENT,
  // Prices: every price, the prepay preview and the money rules, at /payments.
  PAYMENTS_PARENT,
  // Which events send a push (MESITA-5728), then the rate limits (MESITA-6252).
  NOTIFICATIONS_PARENT,
  SECURITY_PARENT,
  DB_PARENT,
];

// Activity — what happened: Logs (the feed, sales and money issues, refunds)
// and Ping, which probes the paid vendors.
export const ACTIVITY_NAV: NavItem[] = [LOGS_PARENT, BILLING_TEST_PARENT];

const SIDEBAR_SECTIONS: {
  id: string;
  label: string;
  items: NavItem[];
}[] = [
  { id: "places", label: "Places", items: PLACES_NAV },
  { id: "people", label: "People", items: PEOPLE_NAV },
  { id: "configurations", label: "Settings", items: CONFIGURATIONS_NAV },
  { id: "activity", label: "Activity", items: ACTIVITY_NAV },
];

/** "Mesita Admin" in the frame: Outfit, as Business and the consumer app draw
 *  the word. The font loads in the root layout, because a `next/font` call in
 *  this module would break `Sidebar.test.ts`. It inherits its colour, because
 *  it sits on the dark rail and on the light phone top bar. */
export function AdminWordmark() {
  return (
    <span className="flex items-baseline gap-2 select-none">
      <span className="font-(family-name:--font-wordmark) text-2xl leading-none font-bold tracking-(--type-tracking-wordmark)">
        Mesita
      </span>
      <span className="text-sm font-medium opacity-60">Admin</span>
    </span>
  );
}
/** One row size, from the Business rail: 40px with a 20px icon slot. The drawer
 *  is a touch target, so it starts at 44px and `lg:` tightens to 40. */
function NavLink({
  href,
  label,
  Icon: RowIcon,
  active,
  onNavigate,
  badge,
}: NavItem & {
  active: boolean;
  onNavigate?: () => void;
  /** MESITA-5409: a short count beside the label ("3 · oldest 2d"). */
  badge?: string | null;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={
        `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors lg:min-h-10 ${FOCUS_RING_ON_DARK_CLASS} ` +
        (active
          ? "bg-background/15 text-background font-medium"
          : "text-background/75 hover:bg-background/10 hover:text-background")
      }
    >
      <span className="flex w-5 shrink-0 justify-center">
        <RowIcon size={20} weight={active ? "fill" : "regular"} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span
          className="bg-background/15 text-background shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
          title={badge === BADGE_UNKNOWN ? "Couldn't read how many are waiting" : undefined}
        >
          {badge === BADGE_UNKNOWN ? (
            <>
              <span aria-hidden>{badge}</span>
              <span className="sr-only">waiting count unknown</span>
            </>
          ) : (
            badge
          )}
        </span>
      ) : null}
    </Link>
  );
}

/** MESITA-6010: a badge whose read fails, so it never looks like nothing is waiting. */
const BADGE_UNKNOWN = "?";

type BadgeAnswer = { ok?: boolean; count?: number; oldest_signed_at?: string | null };

const creditBadgeOf = (b: BadgeAnswer) => creditLinesBadge(b.count ?? 0, b.oldest_signed_at ?? null);
const reportsBadgeOf = (b: BadgeAnswer) => creditLinesBadge(b.count ?? 0, null);

/**
 * A rail row's badge, re-read on every navigation (MESITA-5409).
 * A failed read (non-2xx, `ok: false`, bad JSON, network) shows "?" rather
 * than an empty rail or a stale count (MESITA-6010).
 */
function useRailBadge(url: string, read: (b: BadgeAnswer) => string | null, pathname: string): string | null {
  const [badge, setBadge] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json()) as BadgeAnswer;
        if (!live) return;
        setBadge(!r.ok || !b.ok ? BADGE_UNKNOWN : read(b));
      })
      .catch(() => {
        if (live) setBadge(BADGE_UNKNOWN);
      });
    return () => {
      live = false;
    };
  }, [url, read, pathname]);
  return badge;
}

/** The rail's three badges. One caller: AppShell, once for both rails (MESITA-6013). */
export function useRailBadges(pathname: string): { creditBadge: string | null; reportsBadge: string | null; verificationsBadge: string | null } {
  const creditBadge = useRailBadge("/api/credit-lines-badge", creditBadgeOf, pathname);
  const reportsBadge = useRailBadge("/api/reports-badge", reportsBadgeOf, pathname);
  const verificationsBadge = useRailBadge("/api/verifications-badge", reportsBadgeOf, pathname);
  return { creditBadge, reportsBadge, verificationsBadge };
}

export function Sidebar({ onNavigate, creditBadge = null, reportsBadge = null, verificationsBadge = null }: SidebarProps) {
  const pathname = usePathname();

  // Width is the shell's call, so the rail fills its column. Only the groups
  // scroll, so Account stays reachable on a short window; `-mx-1 px-1` keeps
  // the rows' focus rings from clipping against the scroller.
  return (
    <aside className="border-background/10 bg-foreground text-background pb-safe flex h-full w-full flex-col overflow-hidden border-r px-3 pt-5 scheme-dark lg:pb-3">
      <Link
        href={MULTIPLE_PLACES_PARENT.href}
        onClick={onNavigate}
        title="Mesita Admin"
        className={`mb-5 flex h-10 shrink-0 items-center rounded-lg px-3 ${FOCUS_RING_ON_DARK_CLASS}`}
      >
        <AdminWordmark />
      </Link>

      <nav aria-label="Admin" className="flex min-h-0 flex-1 flex-col">
        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-1 py-0.5">
          {SIDEBAR_SECTIONS.map((section) => (
            <div key={section.id} role="group" aria-label={section.label} className="flex flex-col gap-0.5">
              <p className="text-background/55 flex h-7 shrink-0 items-center px-3 text-xs font-semibold">
                {section.label}
              </p>
              {section.items.map((item) => (
                <NavLink
                  key={item.href}
                  {...item}
                  active={isNavActive(pathname, item.href)}
                  onNavigate={onNavigate}
                  badge={
                    item.href === CREDIT_LINES_PARENT.href
                      ? creditBadge
                      : item.href === REPORTS_PARENT.href
                        ? reportsBadge
                        : item.href === VERIFICATIONS_PARENT.href
                          ? verificationsBadge
                          : null
                  }
                />
              ))}
            </div>
          ))}
        </div>
        <div className="border-background/10 mt-2 shrink-0 border-t pt-2">
          <NavLink
            {...ACCOUNT_NAV}
            active={isNavActive(pathname, ACCOUNT_NAV.href)}
            onNavigate={onNavigate}
          />
        </div>
      </nav>
    </aside>
  );
}
