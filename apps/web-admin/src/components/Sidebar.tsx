"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { ShieldCheckIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { CAPABILITIES_PARENT } from "@/app/(app)/capabilities/nav";
import { BILLING_TEST_PARENT } from "@/app/(app)/billing-test/nav";
import { COST_PARENT } from "@/app/(app)/cost/nav";
import { DB_PARENT } from "@/app/(app)/manage-database/nav";
import { MULTIPLE_PLACES_PARENT } from "@/app/(app)/manage-multiple/nav";
import { SINGLE_PLACE_PARENT } from "@/app/(app)/manage-single/nav";
import { PLACE_SETTINGS_PARENT } from "@/app/(app)/families/nav";
import { SALES_PARENT } from "@/app/(app)/sales/nav";
import { BIDS_PARENT } from "@/app/(app)/bids/nav";
import { TRENDS_PARENT } from "@/app/(app)/trends/nav";
import { TICKETS_PARENT } from "@/app/(app)/tickets/nav";
import { LIMITS_PARENT } from "@/app/(app)/limits/nav";
import { SECURITY_PARENT } from "@/app/(app)/security/nav";
import { COMMERCES_PARENT } from "@/app/(app)/commerces/nav";
import { STRIPES_PARENT } from "@/app/(app)/stripes/nav";
import { CONSUMERS_PARENT } from "@/app/(app)/consumers/nav";
import { MANAGERS_PARENT } from "@/app/(app)/managers/nav";
import { VERIFICATIONS_PARENT } from "@/app/(app)/verifications/nav";
import { REPORTS_PARENT } from "@/app/(app)/reports/nav";
import { REFUNDS_PARENT } from "@/app/(app)/refunds/nav";
import { CREDIT_LINES_PARENT, creditLinesBadge } from "@/app/(app)/credit-lines/nav";
import { FILTERS_PARENT } from "@/app/(app)/filters-config/nav";
import { RESERVATIONS_PARENT } from "@/app/(app)/reservations-config/nav";
import { PAYMENTS_PARENT } from "@/app/(app)/payments/nav";
import { TRANSLATION_BUSINESS, TRANSLATION_CONSUMERS, TRANSLATION_GUEST, TRANSLATION_SERVICE } from "@/app/(app)/translation/nav";
import { isNavActive } from "@/lib/nav-active";
import { FOCUS_RING_ON_DARK_CLASS } from "@/components/admin-ui";

type SidebarProps = {
  onNavigate?: () => void;
  /** Approvals' pending badge. AppShell reads it once per navigation
   *  (useRailBadges) and hands the same value to both rail copies, so
   *  the always-mounted drawer does not double the request (MESITA-6013). */
  creditBadge?: string | null;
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

// Capabilities sits directly under Account, above the groups (Pato,
// 2026-12-22, MESITA-7700): the four switches that hide a whole product
// everywhere. Fixed with Account, so it never scrolls away.
export const TOP_NAV: NavItem[] = [ACCOUNT_NAV, CAPABILITIES_PARENT];

// The rail (MESITA-7364 and MESITA-7367, Pato, 2026-12-18), with Account fixed at the
// top, under the wordmark (Pato, 2026-12-20, MESITA-7501): Objects is what staff look up, Settings every page where
// something is set, Translation what the apps say, Revisions what waits for an answer, Activity what
// happened, Analysis what it costs and whether the vendors answer.
// THE PAGE SET IS CODE-DEFINED: these arrays are the SoT, never mirror them
// into a doc, a comment or a skill file (MESITA-1225).

// Objects (Pato's order, 2026-12-18, MESITA-7416): the database, then what is
// in it, six pages that are the same table (ObjectTable), then the bulk page.
// Admins is a plural noun; route and EFs stay `admin-config` / `admin-*`.
export const OBJECTS_NAV: NavItem[] = [
  DB_PARENT,
  { href: "/admin-config", label: "Admins", Icon: ShieldCheckIcon },
  CONSUMERS_PARENT,
  MANAGERS_PARENT,
  SINGLE_PLACE_PARENT,
  COMMERCES_PARENT,
  STRIPES_PARENT,
  MULTIPLE_PLACES_PARENT,
];

// Settings: Places is one page of four sections (families/nav.ts), then a
// guest's night. Memo left the rail while its chat is off (MESITA-7306); its
// page stays at /memo-config. Prices is at /payments.
export const SETTINGS_NAV: NavItem[] = [
  PLACE_SETTINGS_PARENT,
  FILTERS_PARENT,
  RESERVATIONS_PARENT,
  PAYMENTS_PARENT,
  LIMITS_PARENT,
  SECURITY_PARENT,
];

// Translation: every text of the guest apps and of the Business app, in each
// language (Pato, 2026-12-18, MESITA-7421).
export const TRANSLATION_NAV: NavItem[] = [TRANSLATION_BUSINESS, TRANSLATION_SERVICE, TRANSLATION_CONSUMERS, TRANSLATION_GUEST];

// Revisions: people waiting to run a place (MESITA-5699), places asking for
// a balance limit or due to be stopped or closed, each with a badge; the refunds
// staff can pay (MESITA-7449); and what consumers and places report
// (MESITA-7148). Issues left the rail (MESITA-7448); stuck money is at /issues.
export const REVISIONS_NAV: NavItem[] = [VERIFICATIONS_PARENT, CREDIT_LINES_PARENT, REFUNDS_PARENT, REPORTS_PARENT];

// Activity: Tickets, every place's views, likes, visits, reservations,
// vouchers, gifts and payouts (Pato, 2026-12-18, MESITA-7412), then Sales,
// every Stripe entry (MESITA-7452), then Bids, every bid and who took it
// (MESITA-7662). Logs left the rail "for the moment"; its page stays at /logs.
export const ACTIVITY_NAV: NavItem[] = [TICKETS_PARENT, SALES_PARENT, BIDS_PARENT];

// Analysis: what sold each week, what a place and a call cost, and Ping, which probes the vendors.
export const ANALYSIS_NAV: NavItem[] = [TRENDS_PARENT, COST_PARENT, BILLING_TEST_PARENT];

const SIDEBAR_SECTIONS: {
  id: string;
  label: string;
  items: NavItem[];
}[] = [
  { id: "objects", label: "Objects", items: OBJECTS_NAV },
  { id: "configurations", label: "Settings", items: SETTINGS_NAV },
  { id: "translation", label: "Translation", items: TRANSLATION_NAV },
  { id: "revisions", label: "Revisions", items: REVISIONS_NAV },
  { id: "activity", label: "Activity", items: ACTIVITY_NAV },
  { id: "analysis", label: "Analysis", items: ANALYSIS_NAV },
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
      <span className="text-ds-subhead font-semibold opacity-70">Admin</span>
    </span>
  );
}
/** One row size, from the Business rail: 40px with a 20px icon slot. The drawer
 *  is a touch target, so it starts at 44px and `lg:` tightens to 40. The look
 *  is the design system's WebNav link (MESITA-7627): a capsule, 15px semibold
 *  in on-dark-muted, the current one a pink-950 capsule with pink-200 words. */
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
        `text-ds-subhead flex min-h-11 items-center gap-ds-md rounded-ds-full px-ds-md font-semibold transition-colors lg:min-h-10 ${FOCUS_RING_ON_DARK_CLASS} ` +
        (active
          ? "bg-ds-pink-950 text-ds-pink-200"
          : "text-ds-on-dark-muted hover:text-ds-on-dark")
      }
    >
      <span className="flex w-5 shrink-0 justify-center">
        <RowIcon size={20} weight={active ? "fill" : "regular"} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span
          className="bg-ds-on-dark text-ds-ink text-ds-caption-1 h-5 shrink-0 rounded-ds-full px-ds-sm leading-5 font-semibold"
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
const countBadgeOf = (b: BadgeAnswer) => creditLinesBadge(b.count ?? 0, null);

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
export function useRailBadges(pathname: string): { creditBadge: string | null; verificationsBadge: string | null } {
  const creditBadge = useRailBadge("/api/credit-lines-badge", creditBadgeOf, pathname);
  const verificationsBadge = useRailBadge("/api/verifications-badge", countBadgeOf, pathname);
  return { creditBadge, verificationsBadge };
}

export function Sidebar({ onNavigate, creditBadge = null, verificationsBadge = null }: SidebarProps) {
  const pathname = usePathname();

  // Width is the shell's call, so the rail fills its column. Mesita and
  // Account stay fixed at the top; only the groups scroll. The scrollbar is on
  // the rail's left edge, thin and without a track (Pato, 2026-12-18,
  // MESITA-7448): `rtl` puts it there, `-ml-3 pl-3` gives it the rail's own
  // margin, so it never covers a row, and each group reads `ltr` again.
  return (
    <aside className="bg-ds-ink text-ds-on-dark pb-safe flex h-full w-full flex-col overflow-hidden px-ds-md pt-ds-xl scheme-dark lg:pb-ds-md">
      <Link
        href={MULTIPLE_PLACES_PARENT.href}
        onClick={onNavigate}
        title="Mesita Admin"
        className={`mb-ds-sm flex h-10 shrink-0 items-center rounded-ds-full px-ds-md ${FOCUS_RING_ON_DARK_CLASS}`}
      >
        <AdminWordmark />
      </Link>

      <nav aria-label="Admin" className="flex min-h-0 flex-1 flex-col">
        <div className="border-ds-on-dark-muted/20 mb-ds-md shrink-0 border-b pb-ds-md">
          <div className="flex flex-col gap-0.5">
            {TOP_NAV.map((item) => (
              <NavLink key={item.href} {...item} active={isNavActive(pathname, item.href)} onNavigate={onNavigate} />
            ))}
          </div>
        </div>
        <div dir="rtl" className="-mr-1 -ml-3 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain py-0.5 pr-1 pl-3 [scrollbar-color:color-mix(in_srgb,var(--background)_25%,transparent)_transparent] [scrollbar-width:thin]">
          {SIDEBAR_SECTIONS.map((section) => (
            <div key={section.id} role="group" dir="ltr" aria-label={section.label} className="flex flex-col gap-0.5">
              <p className="text-ds-on-dark-muted text-ds-footnote flex h-7 shrink-0 items-center px-ds-md font-semibold">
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
                        : item.href === VERIFICATIONS_PARENT.href
                          ? verificationsBadge
                          : null
                  }
                />
              ))}
            </div>
          ))}
        </div>
      </nav>
    </aside>
  );
}
