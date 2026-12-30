"use client";

// Which sub-pages the open place page has, for its header's one bar
// (SubPageBar, MESITA-7676). Every page with sub-pages is listed here, so
// they all wear the same menu:
//   Activity  Customers · Views · Reservations · Vouchers · Bills · Gifts ·
//             (Injections, with its flag) · Payouts. Every page has its place
//             from day one (MESITA-7228).
//   Profile   its seven boxes, each the page's hash (lib/profile-view).
//   Partner   Account · Prepaid Vouchers · Capital · Card (MESITA-8162):
//             Payments' three and the place's own card, Card only while its
//             capability is on. Prepaid Vouchers wears a padlock until the
//             place is activated, and so does Capital with its flag. Once
//             the account ended, Account and Card alone.
//   Loyalty   Preview · Stamps · (Notifications, with its flag) · QR
//             (MESITA-7708); no page at all while the Rewards capability
//             is off.
//   Settings  Team · Place, its owner's alone: anyone else has Team and no
//             bar. Ending the account is no sub-page (MESITA-7260): Place
//             stays lit on it.
//   Admin     its sub-pages (MESITA-7260); Lifecycle lights States.
// A page with none answers null and its header has no bar.
// Each sub-page carries its one line (MESITA-7690): the header shows the open
// one's under the bar, so the line describes the sub-page, not the page.

import { usePathname } from "next/navigation";
import { useCapabilities, usePlaceTab, usePlaceTabFlags } from "@/lib/place-tab";
import { useProfileView, profileViews } from "@/lib/profile-view";
import { ADMIN_HOME, ADMIN_PILLS, ADMIN_VIEWS, COMMERCE_VIEWS, MONITOR_TABS, PARTNER_TABS, REWARDS_VIEWS, SETTINGS_VIEWS, adminHref, adminPillOf, commerceHref, placeTabHref, rewardsHref, settingsHref, tabOn, type AdminView, type PlaceTab } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { useSubPagesHidden } from "@/lib/sub-pages-hidden";
import { useT } from "@/i18n/useT";
import { PLACE_TAB_META } from "./place-tab-meta";
import type { SubPage } from "./SubPageBar";

// THE ORDER (Pato, 2026-12-30, MESITA-8162): Customers · Views · Reservations ·
// Vouchers · Bills · Gifts · Injections · Payouts: the two that are money
// reaching the place sit together at the end. `advances` reads Injections.
// MESITA-8036: Bills holds the card's stamps and rewards; Bids live inside
// Vouchers. Neither has a chip of its own.
const ACTIVITY: readonly PlaceTab[] = ["customers", "views", "bookings", "vouchers", "bills", "gifts", "advances", "payouts"];
const ADMIN_LABEL: Record<AdminView, string> = { scores: "Ranking", rush: "Rush", status: "States", lifecycle: "States", actions: "Actions", sources: "Sources", team: "Team" };
const ADMIN_LINE = { scores: "tabs.line.adminScores", rush: "tabs.line.adminRush", status: "tabs.line.adminStatus", lifecycle: "tabs.line.adminStatus", actions: "tabs.line.adminActions", sources: "tabs.line.adminSources", team: "tabs.line.adminTeam" } as const satisfies Record<AdminView, string>;
/** Profile's boxes reuse the words their cards wore (said once: the cards dropped them). */
const PROFILE_LINE = { basics: "profile.aboutSubtitle", photos: "tabs.line.photos", location: "profile.locationSubtitle", hours: "profile.hoursSubtitle", links: "profile.linksSubtitle", reviews: "tabs.line.reviews", reservations: "tabs.line.reservations" } as const;
/** Where Admin's page puts the count of requests that wait, after Team. */
export const ADMIN_WAITING_SLOT_ID = "sub-page-team-waiting";

export type PlaceSubPages = { label: string; items: SubPage[]; current: string; line?: string };

export function usePlaceSubPages(placeId: string, who: { owner: boolean; onboarded: boolean }): PlaceSubPages | null {
  const t = useT();
  const tab = usePlaceTab();
  const flags = usePlaceTabFlags();
  const capabilities = useCapabilities();
  const view = (usePathname() ?? "").split("/")[4];
  const profileView = useProfileView();
  const locked = usePaymentsLocked(placeId, who.onboarded);
  const hidden = useSubPagesHidden();
  if (!tab) return null;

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
  if (tab === "rewards") {
    const items: SubPage[] = [
      { key: "preview", label: t("tabs.label.rewardsPreview"), href: rewardsHref(placeId, "preview"), line: t("tabs.line.rewardsPreview") },
      { key: "card", label: t("tabs.label.rewardsCard"), href: rewardsHref(placeId, "card"), line: t("tabs.line.rewardsCard") },
      // MESITA-8067: behind the flag `place_notices`.
      ...(flags.notices === true ? [{ key: "notifications", label: t("tabs.label.rewardsNotices"), href: rewardsHref(placeId, "notifications"), line: t("tabs.line.rewardsNotices") }] : []),
      { key: "qr", label: t("tabs.label.rewardsQr"), href: rewardsHref(placeId, "qr"), line: t("tabs.line.rewardsQr") },
    ];
    return { label: t("tabs.label.loyalty"), current: REWARDS_VIEWS.find((v) => v === view) ?? "card", items };
  }
  if (PARTNER_TABS.includes(tab)) {
    // Each only while its capability is on.
    const items: SubPage[] = [];
    if (tabOn("payments", capabilities)) {
      const padlock = locked ? t("commerce.label.locked") : undefined;
      items.push({ key: "setup", label: t("common.label.account"), href: commerceHref(placeId, "setup"), line: t("tabs.line.account") });
      // An ended account is one page at every address, Account's here.
      if (!hidden) items.push(
        { key: "manage", label: t("tabs.label.prepaidVouchers"), href: commerceHref(placeId, "manage"), locked: padlock, line: t("tabs.line.loyaltyVouchers") },
        { key: "capital", label: t("tabs.label.capital"), href: commerceHref(placeId, "capital"), locked: flags.advances === true ? padlock : undefined, line: t("tabs.line.capital") },
      );
    }
    if (tabOn("card", capabilities)) items.push({ key: "card", label: t("tabs.label.card"), href: placeTabHref(placeId, "card"), line: t("tabs.card") });
    if (items.length < 2) return null;
    return { label: t("tabs.label.partner"), current: tab === "card" ? "card" : hidden ? "setup" : (COMMERCE_VIEWS.find((v) => v === view) ?? "setup"), items };
  }
  // An editor or a viewer has Team alone: Place is its owner's (MESITA-7699).
  if (tab === "settings" && who.owner) {
    const items: SubPage[] = [
      { key: "team", label: t("tabs.label.team"), href: settingsHref(placeId, "team"), line: t("tabs.line.team") },
      { key: "place", label: t("common.label.place"), href: settingsHref(placeId, "place"), line: t("tabs.line.place") },
    ];
    return { label: t("profile.label.settings"), current: SETTINGS_VIEWS.find((v) => v === view) ?? (view === "terminate" ? "place" : "team"), items };
  }
  if (tab === "admin") {
    const current = adminPillOf(ADMIN_VIEWS.find((v) => v === view) ?? ADMIN_HOME);
    return { label: "Admin", current, items: ADMIN_PILLS.map((k) => ({ key: k, label: ADMIN_LABEL[k], href: adminHref(placeId, k), slotId: k === "team" ? ADMIN_WAITING_SLOT_ID : undefined, line: t(ADMIN_LINE[k]) })) };
  }
  return null;
}
