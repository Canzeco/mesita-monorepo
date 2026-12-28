"use client";

// Which sub-pages the open place page has, for its header's one bar
// (SubPageBar, MESITA-7676). Every page with sub-pages is listed here, so
// they all wear the same menu:
//   Activity  Customers · Views · Reservations · Rewards · Vouchers ·
//             (Bids, with its flag, after Vouchers: MESITA-7644) · Bills · Gifts ·
//             Payouts. Every page has its place from day one (MESITA-7228).
//   Profile   its seven boxes, each the page's hash (lib/profile-view).
//   Prepaid   one page, no bar (MESITA-8091): Payments' `manage`, what
//             guests can buy ahead.
//   Loyalty   Preview · Stamps · (Notifications, with its flag) · QR
//             (MESITA-7708), while the Rewards capability is on; off, the
//             page says it isn't available yet and has no bar.
//   Business  Account · Google · Premier · Team · Place (MESITA-8037):
//             Payments' two, Premier, and Settings' two, Place its owner's
//             alone. Google wears a padlock until the place is activated.
//             Ending the account is no sub-page (MESITA-7260): Place stays
//             lit on it.
//   Admin     its sub-pages (MESITA-7260); Lifecycle lights States.
// A page with none answers null and its header has no bar.
// Each sub-page carries its one line (MESITA-7690): the header shows the open
// one's under the bar, so the line describes the sub-page, not the page.

import { usePathname, useSearchParams } from "next/navigation";
import { useCapabilities, usePlaceTab, usePlaceTabFlags } from "@/lib/place-tab";
import { useProfileView, profileViews } from "@/lib/profile-view";
import { ADMIN_HOME, ADMIN_PILLS, ADMIN_VIEWS, BUSINESS_TABS, COMMERCE_VIEWS, MONITOR_TABS, REWARDS_VIEWS, SETTINGS_VIEWS, adminHref, adminPillOf, commerceHref, commerceLanding, placeTabHref, rewardsHref, settingsHref, tabOn, type AdminView, type PlaceTab } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { useSubPagesHidden } from "@/lib/sub-pages-hidden";
import { useT } from "@/i18n/useT";
import { PLACE_TAB_META } from "./place-tab-meta";
import type { SubPage } from "./SubPageBar";

// THE ORDER (Pato, 2026-12-27, MESITA-8087): Customers · Views · Reservations ·
// Prepayments · Injections · Bills · Gifts · Payouts. The keys keep their old
// names: `vouchers` reads Prepayments, `advances` Injections, `bills` Bills.
// MESITA-8036: Bills holds the card's stamps and rewards; Bids live inside
// Prepayments. Neither has a chip of its own.
const ACTIVITY: readonly PlaceTab[] = ["customers", "views", "bookings", "vouchers", "advances", "bills", "gifts", "payouts"];
const ADMIN_LABEL: Record<AdminView, string> = { scores: "Ranking", rush: "Rush", status: "States", lifecycle: "States", actions: "Actions", sources: "Sources", team: "Team" };
const ADMIN_LINE = { scores: "tabs.line.adminScores", rush: "tabs.line.adminRush", status: "tabs.line.adminStatus", lifecycle: "tabs.line.adminStatus", actions: "tabs.line.adminActions", sources: "tabs.line.adminSources", team: "tabs.line.adminTeam" } as const satisfies Record<AdminView, string>;
/** Profile's boxes reuse the words their cards wore (said once: the cards dropped them). */
const PROFILE_LINE = { basics: "profile.aboutSubtitle", photos: "tabs.line.photos", location: "profile.locationSubtitle", hours: "profile.hoursSubtitle", links: "profile.linksSubtitle", reviews: "tabs.line.reviews", reservations: "tabs.line.reservations" } as const;
/** Where Admin's page puts the count of requests that wait, after Team. */
export const ADMIN_WAITING_SLOT_ID = "sub-page-team-waiting";

/** Whether the open page is Prepaid: Payments' `manage` address (MESITA-8091).
 *  `/payments` alone never stays: it opens Account or moves to `manage`
 *  (CommercePage). */
export function onPrepaid(tab: PlaceTab | null, view: string | undefined): boolean {
  return tab === "payments" && view === "manage";
}

export type PlaceSubPages = { label: string; items: SubPage[]; current: string; line?: string };

export function usePlaceSubPages(placeId: string, who: { owner: boolean; onboarded: boolean }): PlaceSubPages | null {
  const t = useT();
  const tab = usePlaceTab();
  const flags = usePlaceTabFlags();
  const capabilities = useCapabilities();
  const view = (usePathname() ?? "").split("/")[4];
  const fromStripe = useSearchParams()?.has("stripe") ?? false;
  const profileView = useProfileView();
  const locked = usePaymentsLocked(placeId, who.onboarded);
  const hidden = useSubPagesHidden();
  if (!tab || hidden) return null;

  if (MONITOR_TABS.includes(tab)) {
    // MESITA-7700: a sub-page whose capability is off is not listed.
    // Bids and Funding also wait for their own flag.
    // Visits shows where bills or Rewards is on: a place with the card alone still has its stamps.
    const base = ACTIVITY.filter((k) => (tabOn(k, capabilities) || (k === "bills" && tabOn("reward-events", capabilities))) && (k !== "advances" || flags.advances === true));
    // Likes lights Views; Card payments has no place of its own, so
    // when a link reached it the bar names it last.
    const current = tab === "likes" ? "views" : tab === "reward-events" ? "bills" : tab === "past-bids" ? "vouchers" : tab;
    const tabs = base.includes(current) ? base : [...base, current];
    // Likes keeps its own line under Views' chip.
    return { label: t("monitor.label.activity"), current, line: tab === current ? undefined : t(`tabs.${tab}`), items: tabs.map((k) => ({ key: k, label: PLACE_TAB_META[k].label, href: placeTabHref(placeId, k), line: t(`tabs.${k}`) })) };
  }
  if (tab === "profile") {
    return { label: t("profile.label.profile"), current: profileView, items: profileViews(capabilities).map((k) => ({ key: k, label: t(`profile.label.${k}`), href: `#${k}`, line: t(PROFILE_LINE[k]) })) };
  }
  // MESITA-8091: Prepaid is one page, Payments' `manage` at its old address,
  // so it has no bar; the header wears its name and line (PlaceTabTitle).
  if (onPrepaid(tab, view)) return null;
  if (tab === "rewards") {
    // While the Rewards capability is off the page only says Loyalty isn't
    // available yet: no sub-page is reachable.
    if (!capabilities.rewards) return null;
    const items: SubPage[] = [
      { key: "preview", label: t("tabs.label.rewardsPreview"), href: rewardsHref(placeId, "preview"), line: t("tabs.line.rewardsPreview") },
      { key: "card", label: t("tabs.label.rewardsCard"), href: rewardsHref(placeId, "card"), line: t("tabs.line.rewardsCard") },
      // MESITA-8067: behind the flag `place_notices`.
      ...(flags.notices === true ? [{ key: "notifications", label: t("tabs.label.rewardsNotices"), href: rewardsHref(placeId, "notifications"), line: t("tabs.line.rewardsNotices") }] : []),
      { key: "qr", label: t("tabs.label.rewardsQr"), href: rewardsHref(placeId, "qr"), line: t("tabs.line.rewardsQr") },
    ];
    return { label: t("tabs.label.loyalty"), current: REWARDS_VIEWS.find((v) => v === view) ?? "card", items };
  }
  if (BUSINESS_TABS.includes(tab)) {
    // One bar for the three (MESITA-8037): Account · Payments · Google, then
    // Premier, then Team and, for the owner, Place. Each only while its
    // capability is on.
    const items: SubPage[] = [];
    if (tabOn("payments", capabilities)) {
      items.push(
        { key: "setup", label: t("common.label.account"), href: commerceHref(placeId, "setup"), line: t("tabs.line.account") },
        // What the place sells (`manage`) is the menu's Prepaid (MESITA-8091).
        { key: "google", label: t("commerce.label.google"), href: commerceHref(placeId, "google"), locked: locked ? t("commerce.label.locked") : undefined, line: t("tabs.line.google") },
      );
    }
    if (tabOn("premier", capabilities)) items.push({ key: "premier", label: t("tabs.label.premier"), href: placeTabHref(placeId, "premier"), line: t("tabs.premier") });
    if (tabOn("settings", capabilities)) {
      // An editor or a viewer has Team alone: Place is its owner's (MESITA-7699).
      items.push({ key: "team", label: t("tabs.label.team"), href: settingsHref(placeId, "team"), line: t(who.owner ? "tabs.line.team" : "tabs.settingsTeam") });
      if (who.owner) items.push({ key: "place", label: t("common.label.place"), href: settingsHref(placeId, "place"), line: t("tabs.line.place") });
    }
    const asked = COMMERCE_VIEWS.find((v) => v === view) ?? commerceLanding(!locked, fromStripe);
    const current = tab === "premier" ? "premier" : tab === "settings" ? (SETTINGS_VIEWS.find((v) => v === view) ?? (view === "terminate" ? "place" : "team")) : asked === "google" ? asked : "setup";
    return { label: t("common.label.commerce"), current, items };
  }
  if (tab === "admin") {
    const current = adminPillOf(ADMIN_VIEWS.find((v) => v === view) ?? ADMIN_HOME);
    return { label: "Admin", current, items: ADMIN_PILLS.map((k) => ({ key: k, label: ADMIN_LABEL[k], href: adminHref(placeId, k), slotId: k === "team" ? ADMIN_WAITING_SLOT_ID : undefined, line: t(ADMIN_LINE[k]) })) };
  }
  return null;
}
