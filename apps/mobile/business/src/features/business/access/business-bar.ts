import { useRouter, type Href } from "expo-router";

import type { SubPages } from "../components/sub-page-bar";
import { commerceHref, placeHref, rewardsHref, settingsHref, TAB_META, tabOn, type RewardsView } from "./menu";
import { useBusinessIdentity, useCapabilities, useFramePlace } from "./queries";
import type { BusinessT } from "./words";

/** Business's sub-pages (the web's place-sub-pages, MESITA-8037): Payments'
 *  two, Premier, and Settings' Team and Place. */
type BusinessKey = "setup" | "manage" | "premier" | "team" | "place";

function hrefOf(placeId: string, key: BusinessKey): string {
  if (key === "setup" || key === "manage") return commerceHref(placeId, key);
  return key === "premier" ? placeHref(placeId, "premier") : settingsHref(placeId, key);
}

/** The one bar Payments, Premier and Settings wear (Pato, 2026-12-26,
 *  MESITA-8037): Account · Payments · Premier · Team · Place, each only while
 *  its capability is on, Place its owner's alone. `locked` puts the padlock on
 *  Payments until the place is activated; `ended` drops it, since an ended
 *  account sells nothing. */
export function useBusinessBar(placeId: string, value: BusinessKey, t: BusinessT, opts: { locked?: boolean; ended?: boolean } = {}): SubPages<BusinessKey> {
  const router = useRouter();
  const capabilities = useCapabilities(placeId);
  const owner = useFramePlace(placeId).data?.seat === "owner";
  const items: SubPages<BusinessKey>["items"] = [
    ...(tabOn("payments", capabilities)
      ? [
          { key: "setup" as const, label: t("common.label.account"), line: t("tabs.line.account") },
          // Loyalty › Vouchers where the card is on (MESITA-8038).
          ...(opts.ended || tabOn("rewards", capabilities) ? [] : [{ key: "manage" as const, label: t("commerce.label.payments"), locked: opts.locked, line: t("tabs.line.sell") }]),
        ]
      : []),
    ...(tabOn("premier", capabilities) ? [{ key: "premier" as const, label: TAB_META.premier.label, line: t("tabs.premier") }] : []),
    { key: "team" as const, label: t("tabs.label.team"), line: t(owner ? "tabs.line.team" : "tabs.settingsTeam") },
    ...(owner ? [{ key: "place" as const, label: t("common.label.place"), line: t("tabs.line.place") }] : []),
  ];
  return { label: TAB_META.payments.label, items, value, onPick: (key) => router.replace(hrefOf(placeId, key) as Href) };
}

/** Loyalty's sub-pages (the web's place-sub-pages, MESITA-8038). */
type LoyaltyKey = RewardsView | "vouchers";

/** Whether what the place sells is Loyalty › Vouchers here: the card and
 *  Payments are both on. Off, it stays Business › Payments. */
export function useLoyaltyVouchers(placeId: string): boolean {
  const capabilities = useCapabilities(placeId);
  return tabOn("rewards", capabilities) && tabOn("payments", capabilities);
}

/** The one bar Loyalty's pages wear: Preview · Stamps · Vouchers · QR.
 *  Vouchers is Payments' `manage` page, there while Payments is on, with its
 *  padlock until the place is activated. */
export function useLoyaltyBar(placeId: string, value: LoyaltyKey, t: BusinessT, opts: { locked?: boolean } = {}): SubPages<LoyaltyKey> {
  const router = useRouter();
  const vouchers = useLoyaltyVouchers(placeId);
  const notices = useBusinessIdentity().data?.flags.place_notices === true;
  const items: SubPages<LoyaltyKey>["items"] = [
    { key: "preview" as const, label: t("tabs.label.rewardsPreview"), line: t("tabs.line.rewardsPreview") },
    { key: "card" as const, label: t("tabs.label.rewardsCard"), line: t("tabs.line.rewardsCard") },
    ...(vouchers || value === "vouchers" ? [{ key: "vouchers" as const, label: t("common.label.vouchers"), locked: opts.locked, line: t("tabs.line.loyaltyVouchers") }] : []),
    // MESITA-8067: behind the flag `place_notices`.
    ...(notices || value === "notifications" ? [{ key: "notifications" as const, label: t("tabs.label.rewardsNotices"), line: t("tabs.line.rewardsNotices") }] : []),
    { key: "qr" as const, label: t("tabs.label.rewardsQr"), line: t("tabs.line.rewardsQr") },
  ];
  return { label: TAB_META.rewards.label, items, value, onPick: (key) => router.replace((key === "vouchers" ? commerceHref(placeId, "manage") : rewardsHref(placeId, key)) as Href) };
}
