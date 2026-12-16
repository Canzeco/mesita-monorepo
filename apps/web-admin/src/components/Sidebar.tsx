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
import { PARTNERS_PARENT } from "@/app/(app)/partners/nav";
import { REFERRAL_PAYOUTS_PARENT } from "@/app/(app)/payouts/referrals/nav";
import { REFUND_PAYOUTS_PARENT } from "@/app/(app)/payouts/refunds/nav";
import { NOTIFICATIONS_PARENT } from "@/app/(app)/notifications/nav";
import { CREDIT_LINES_PARENT, creditLinesBadge } from "@/app/(app)/credit-lines/nav";
import {
  CREATION_PARENT,
  UPRICH_PARENT,
} from "@/app/(app)/enricher-config/nav";
import { EDITION_PARENT } from "@/app/(app)/edition-config/nav";
import { FILTERS_PARENT } from "@/app/(app)/filters-config/nav";
import { MEMO_PARENT } from "@/app/(app)/memo-config/nav";
import { RESERVATIONS_PARENT } from "@/app/(app)/reservations-config/nav";
import { PAYMENTS_PARENT } from "@/app/(app)/payments/nav";
import { MODELS_PARENT } from "@/app/(app)/models-config/nav";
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
};

type NavItem = {
  href: string;
  label: string;
  Icon: Icon;
};

// Labels never repeat their section heading — the heading already says
// "Configurations", so no item ends in "Config" (MESITA-1073).
// Each label lives in its route's nav.ts; the Sidebar is their only consumer.
const ACCOUNT_NAV: NavItem = { href: "/account", label: "Account", Icon: UserCircleIcon };

// The rail (MESITA-6255): Places · People · Payouts · Configurations ·
// System · Activity, with Account at the foot (MESITA-3261). Alerts (Global Monitor, Credits Liability) are deleted, routes and
// all — Pato, 2026-10-10: "kill the stupid alerts". Testing › Billing went
// with them and came back the same day (MESITA-2125).

// Places · People · System replace the one Manage list (Pato, 2026-12-06,
// MESITA-6255: "sort this in a better way, better sections"). Manage had grown
// to twelve rows; each row now sits under what it is about.
//
// Places — the places Mesita lists, MANY at once, then ONE (MESITA-2084),
// then every reservation ticket (MESITA-3960; its policy stays on
// Configurations › Reservations), then each place's credit line.
export const PLACES_NAV: NavItem[] = [
  MULTIPLE_PLACES_PARENT,
  SINGLE_PLACE_PARENT,
  MANAGE_RESERVATIONS_PARENT,
  CREDIT_LINES_PARENT,
];

// People — every guest, everyone who runs a place on Mesita Business
// (MESITA-5386), the people waiting to become one (MESITA-5699), what guests
// and places report (MESITA-7148), partners and their codes (MESITA-5755), and last who may operate this console. Admins is
// a plural noun: the row lists WHO has access; route and EFs stay
// `admin-config` / `admin-*`.
export const PEOPLE_NAV: NavItem[] = [
  CONSUMERS_PARENT,
  MANAGERS_PARENT,
  VERIFICATIONS_PARENT,
  REPORTS_PARENT,
  PARTNERS_PARENT,
  { href: "/admin-config", label: "Admins", Icon: ShieldCheckIcon },
];

// Payouts — where staff send people money (MESITA-7133): what a code earned,
// and the credit of a restaurant whose Commerce account ended.
export const PAYOUTS_NAV: NavItem[] = [REFERRAL_PAYOUTS_PARENT, REFUND_PAYOUTS_PARENT];

// System — the backend itself: the database, which events send a push
// (MESITA-5728) and the rate limits (MESITA-6252).
export const SYSTEM_NAV: NavItem[] = [DB_PARENT, NOTIFICATIONS_PARENT, SECURITY_PARENT];

// Configurations. Models, then Atlas (the Mesita Families,
// Google's categories enabled and not enabled on Mesita, and every tag),
// then Creation, Updation, Edition, Discovery, Memo, Reservations, Payments.
// The row left Manage for this rail (Pato, 2026-10-13) and took the name
// Atlas (Pato, 2026-10-14). The rest stays the MESITA-2083 order: which
// model each subsystem thinks with, then a place's life (Creation, then
// Updation, then Edition), then a guest's night (how they find a place, how they book it).
//
// Visits (with Ojo and Visits Rewards), Orders and Payments were off-rail
// pages until MESITA-2088 deleted them: the MVP has no Second Stage.
//
// Memo, the guest's chat agent, is a row since MESITA-7173 (Pato): it
// searches with Discovery and books through Reservations, so it sits between.

/**
 * THE CONFIG PAGE SET IS CODE-DEFINED. This array is the SoT — never mirror
 * the list into a doc, a comment or a skill file (MESITA-1225).
 *
 * Every prose copy of it drifted within two days of the MESITA-1175 rail
 * rework: Rules §0, Product Rules §A, the doctor's Scope 4 and the comment
 * block 20 lines above this one all disagreed with each other and with the
 * console. Same argument `_shared/places/channels.ts` makes about `ChannelKey` — it
 * has never drifted, because there is nothing to copy.
 *
 * Anything that needs to know the set imports it. Anything that only needs to
 * NAME it points here instead of enumerating.
 */
export const CONFIGURATIONS_NAV: NavItem[] = [
  // Models — every AI job and its model; two are picked here. /general-config
  // redirects here (MESITA-1788).
  MODELS_PARENT,
  // Taxonomy. The switches write discovery_config. The lists do not.
  FAMILIES_PARENT,
  // Creation, then Updation: Fast Update, Deep Update and Rebuild on one page (MESITA-3934).
  CREATION_PARENT,
  UPRICH_PARENT,
  // Edition: the rules for what a person changes by hand (MESITA-6908).
  EDITION_PARENT,
  // Discovery.
  FILTERS_PARENT,
  // Memo: the guest's chat agent, its voice and its search (MESITA-7173).
  MEMO_PARENT,
  RESERVATIONS_PARENT,
  // Payments: every price, the offers and the money rules (MESITA-6873:
  // Offers and Pricing merged).
  PAYMENTS_PARENT,
];

// Activity — platform observability (MESITA-2745): logs. Feedback left
// (MESITA-6254, Pato: "remove the feedback. only leave logs."). The old Extra
// section merged in (MESITA-6255): Ping probes the paid vendors, Cost is the
// per-place bill (MESITA-4518).
export const ACTIVITY_NAV: NavItem[] = [LOGS_PARENT, BILLING_TEST_PARENT, COST_PARENT];

const SIDEBAR_SECTIONS: {
  id: string;
  label: string;
  items: NavItem[];
}[] = [
  { id: "places", label: "Places", items: PLACES_NAV },
  { id: "people", label: "People", items: PEOPLE_NAV },
  { id: "payouts", label: "Payouts", items: PAYOUTS_NAV },
  { id: "configurations", label: "Configurations", items: CONFIGURATIONS_NAV },
  { id: "system", label: "System", items: SYSTEM_NAV },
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

/** The rail's two badges. One caller: AppShell, once for both rails (MESITA-6013). */
export function useRailBadges(pathname: string): { creditBadge: string | null; reportsBadge: string | null } {
  const creditBadge = useRailBadge("/api/credit-lines-badge", creditBadgeOf, pathname);
  const reportsBadge = useRailBadge("/api/reports-badge", reportsBadgeOf, pathname);
  return { creditBadge, reportsBadge };
}

export function Sidebar({ onNavigate, creditBadge = null, reportsBadge = null }: SidebarProps) {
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
                  badge={item.href === CREDIT_LINES_PARENT.href ? creditBadge : item.href === REPORTS_PARENT.href ? reportsBadge : null}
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
